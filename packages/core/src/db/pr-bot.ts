// GitHub events for a connected repository: a PR gets a preview-vs-production comment, a merge or
// a push to the default branch is logged as a deploy change.
import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import { addDays, toIsoDate } from '../dates.ts';
import type { Repo } from '../github.ts';
import { readText } from '../http-body.ts';
import {
  COMMENT_MARKER,
  comparePages,
  MAX_PAGES,
  type PageReport,
  type PageView,
  pathsFromFiles,
  previewBase,
  renderComment,
  siteFiles,
  viewOf,
} from '../pr-bot.ts';
import { publicFetch } from '../public-url.ts';
import { hostOf } from '../referrer.ts';
import { CRAWLER_UA } from '../sitemap.ts';
import { type LoggedChange, logChange } from './changes.ts';
import { rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

export type RepoHints = { github: string; previewUrl?: string; roots?: string[] };

const HTML_BYTES = 1_500_000;
const REDIRECTS = 3;
const DEPLOY_PATHS = 20;
const REVIEW_ACTIONS = new Set(['opened', 'synchronize', 'reopened', 'ready_for_review']);

type Payload = {
  action?: string;
  repository?: { full_name?: string; default_branch?: string };
  installation?: { id?: number };
  sender?: { login?: string };
  pull_request?: {
    number: number;
    title: string;
    merged?: boolean;
    merged_at?: string | null;
    merge_commit_sha?: string | null;
    user?: { login?: string };
    head: { sha: string; ref: string };
  };
  ref?: string;
  after?: string;
  deleted?: boolean;
  head_commit?: { message?: string; timestamp?: string } | null;
  pusher?: { name?: string };
  commits?: { added?: string[]; modified?: string[]; removed?: string[] }[];
};

export type GithubDeps = {
  repoFor: (installation: number, repo: string) => Promise<Repo | null>;
  fetcher?: typeof fetch;
  today?: string;
  defer?: (work: Promise<unknown>) => void;
};

export type GithubResult = {
  handled: string;
  queued?: true;
  change?: LoggedChange & { domain: string };
};

export async function connectRepo(t: Tenant, domain: string, hints: RepoHints) {
  const [site] = await t.db
    .select({ id: schema.sites.id, hints: schema.sites.repoHints })
    .from(schema.sites)
    .where(eq(schema.sites.domain, domain));
  if (!site) return false;
  await t.db
    .update(schema.sites)
    .set({ repoHints: { ...site.hints, ...hints } })
    .where(eq(schema.sites.id, site.id));
  return true;
}

async function repoSite(t: Tenant, repo: string) {
  const [site] = await rows<{ id: string; domain: string; hints: string }>(
    t,
    sql`select id, domain, repo_hints as hints from sites
      where lower(json_extract(repo_hints, '$.github')) = ${repo.toLowerCase()}
        and status = 'active' and id in ${ownedSites(t)}`,
  );
  return site
    ? { id: site.id, domain: site.domain, hints: JSON.parse(site.hints) as RepoHints }
    : null;
}

async function pathShares(t: Tenant, siteId: string, paths: string[], today: string) {
  const from = addDays(today, -28);
  const [total] = await rows<{ clicks: number }>(
    t,
    sql`select coalesce(sum(clicks), 0) as clicks from gsc_page_daily
      where site_id = ${siteId} and date >= ${from}`,
  );
  const per = await rows<{ path: string; clicks: number }>(
    t,
    sql`select path, sum(clicks) as clicks from gsc_page_daily
      where site_id = ${siteId} and date >= ${from}
        and path in (${sql.join(
          paths.map((p) => sql`${p}`),
          sql`, `,
        )})
      group by path`,
  );
  const clicks = new Map(per.map((r) => [r.path, r.clicks]));
  return new Map(
    paths.map((p) => [p, total?.clicks ? (clicks.get(p) ?? 0) / total.clicks : 0] as const),
  );
}

async function view(url: string, fetcher: typeof fetch): Promise<PageView> {
  try {
    const got = await publicFetch(
      url,
      { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': CRAWLER_UA } },
      fetcher,
      REDIRECTS,
    );
    if (got)
      return viewOf(
        await readText(got.res, HTML_BYTES, { anyStatus: true }),
        got.res.status,
        got.url,
      );
  } catch {}
  return viewOf(null, 0, url);
}

async function review(
  t: Tenant,
  site: NonNullable<Awaited<ReturnType<typeof repoSite>>>,
  pr: NonNullable<Payload['pull_request']>,
  repo: Repo,
  fetcher: typeof fetch,
  today: string,
): Promise<GithubResult> {
  const paths = pathsFromFiles(await repo.files(pr.number), site.hints.roots);
  if (!paths.length) return { handled: 'no site pages changed' };
  const shares = await pathShares(t, site.id, paths, today);
  const ranked = [...paths].sort((a, b) => (shares.get(b) ?? 0) - (shares.get(a) ?? 0));
  const shown = ranked.slice(0, MAX_PAGES);
  const base = previewBase(site.hints.previewUrl, {
    number: pr.number,
    sha: pr.head.sha,
    branch: pr.head.ref,
  });
  const hosts = { prod: site.domain, preview: base ? hostOf(base) : site.domain };
  const pages: PageReport[] = await Promise.all(
    shown.map(async (path) => ({
      path,
      share: shares.get(path) ?? 0,
      diffs: base
        ? comparePages(
            await view(`https://${site.domain}${path}`, fetcher),
            await view(`${base}${path}`, fetcher),
            hosts,
            path,
          )
        : null,
    })),
  );
  const hidden = ranked.length - shown.length;
  const body = renderComment({
    pages,
    hidden,
    total: paths.reduce((a, p) => a + (shares.get(p) ?? 0), 0),
    previewUrl: base,
  });
  await repo.upsertComment(pr.number, COMMENT_MARKER, body);
  return { handled: `commented on ${shown.length} pages` };
}

const deployKey = (repo: string, sha: string) => `deploy:${repo}:${sha}`.toLowerCase();

const message = (title: string) => title.replace(/\s+/g, ' ').trim().slice(0, 150);

async function logDeploy(
  t: Tenant,
  site: { domain: string },
  d: {
    key: string;
    summary: string;
    actor: string;
    date: string;
    commit: string;
    files: string[] | null;
    roots?: string[] | undefined;
  },
): Promise<GithubResult> {
  const files = d.files && siteFiles(d.files);
  if (files && !files.length) return { handled: 'no site files changed' };
  const paths = files ? pathsFromFiles(files, d.roots) : [];
  const wide = files !== null && (paths.length === 0 || paths.length > DEPLOY_PATHS);
  const change = await logChange(t, {
    domain: site.domain,
    path: null,
    paths: wide ? [] : paths,
    kind: wide ? 'template' : 'other',
    summary: d.summary.slice(0, 200),
    actor: d.actor,
    date: d.date,
    commit: d.commit,
    source: 'deploy',
    idempotencyKey: d.key,
  });
  return {
    handled: change.created ? 'deploy logged' : 'deploy already logged',
    change: { ...change, domain: site.domain },
  };
}

export async function handleGithubEvent(
  t: Tenant,
  event: string,
  payload: Payload,
  deps: GithubDeps,
): Promise<GithubResult> {
  const fullName = payload.repository?.full_name;
  if (!fullName || (event !== 'pull_request' && event !== 'push')) return { handled: 'ignored' };
  const site = await repoSite(t, fullName);
  if (!site) return { handled: 'repository not connected' };
  const fetcher = deps.fetcher ?? fetch;
  const today = deps.today ?? toIsoDate(new Date());
  const installation = payload.installation?.id;
  const repoOf = async () => (installation ? deps.repoFor(installation, fullName) : null);
  const pr = payload.pull_request;

  if (event === 'pull_request' && pr) {
    if (payload.action && REVIEW_ACTIONS.has(payload.action)) {
      const run = async (): Promise<GithubResult> => {
        const repo = await repoOf();
        if (repo) return review(t, site, pr, repo, fetcher, today);
        console.warn(`review of ${fullName}#${pr.number} skipped: GitHub App keys are not set`);
        return { handled: 'app keys are not set' };
      };
      if (!deps.defer) return run();
      deps.defer(run().catch((e) => console.error('review failed:', (e as Error)?.message)));
      return { handled: 'review queued', queued: true };
    }
    if (payload.action === 'closed' && pr.merged && pr.merge_commit_sha) {
      // note: a failed token or file listing logs the deploy as a site-wide change, without paths.
      const files = await repoOf()
        .then((repo) => repo?.files(pr.number) ?? null)
        .catch(() => null);
      return logDeploy(t, site, {
        key: deployKey(fullName, pr.merge_commit_sha),
        summary: `Merged PR #${pr.number}: ${message(pr.title)}`,
        actor: `github:${pr.user?.login ?? 'unknown'}`,
        date: (pr.merged_at ?? today).slice(0, 10),
        commit: pr.merge_commit_sha,
        files,
        roots: site.hints.roots,
      });
    }
    return { handled: 'ignored' };
  }

  const main = payload.repository?.default_branch;
  if (
    event === 'push' &&
    payload.after &&
    !payload.deleted &&
    payload.ref === `refs/heads/${main}`
  ) {
    const touched = (Array.isArray(payload.commits) ? payload.commits : []).flatMap((c) =>
      c && typeof c === 'object'
        ? [...(c.added ?? []), ...(c.modified ?? []), ...(c.removed ?? [])]
        : [],
    );
    const head = payload.head_commit;
    return logDeploy(t, site, {
      key: deployKey(fullName, payload.after),
      summary: `Push to ${main}: ${message(head?.message?.split('\n')[0] ?? payload.after.slice(0, 8))}`,
      actor: `github:${payload.pusher?.name ?? 'unknown'}`,
      date: (head?.timestamp ?? today).slice(0, 10),
      commit: payload.after,
      files: touched.length ? touched : null,
      roots: site.hints.roots,
    });
  }
  return { handled: 'ignored' };
}

export const normalizeRepo = (value: string) =>
  value
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$|\/$/g, '');
