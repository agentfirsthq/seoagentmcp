import type { ChangeKind } from '@seoagentmcp/contracts';
import { publicHttpsUrl } from './public-url.ts';

export const BRANCH_PREFIX = 'seoagentmcp/';
export const RISK_CLICKS = 100;
const OWN_BRANCH = new RegExp(`^${BRANCH_PREFIX}[\\w.-]+$`);
const SITE_WIDE: readonly ChangeKind[] = ['robots', 'template', 'redirect'];

export type Risk = { risky: boolean; reason: string };

export function changeRisk(c: { kind: ChangeKind; path: string | null; clicks28: number }): Risk {
  if (c.path === null) return { risky: true, reason: 'The change is site-wide.' };
  if (SITE_WIDE.includes(c.kind))
    return { risky: true, reason: `A ${c.kind} change reaches the whole site.` };
  if (c.clicks28 >= RISK_CLICKS)
    return {
      risky: true,
      reason: `${c.path} has ${c.clicks28} clicks in 28 days, at least ${RISK_CLICKS}.`,
    };
  return { risky: false, reason: `${c.path} has ${c.clicks28} clicks in 28 days.` };
}

const SHARED_FILE =
  /(^|\/)(robots\.txt|sitemap[^/]*|_redirects|_headers|\.github\/|\.env[^/]*|wrangler\.[a-z]+|package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|middleware\.[a-z]+)|layout|template|config|workflow/i;

const CONTENT_ROOTS = ['src/pages/', 'content/', 'app/', 'pages/'];
const PAGE_EXT = ['md', 'mdx', 'astro', 'html', 'htm', 'tsx', 'jsx', 'vue', 'svelte'];
const MAX_LISTED_FILES = 300;
const NOT_PLAIN_ASCII = /[^ -~]/;

function isPageFile(file: string, page: string[]): boolean {
  const name = file.normalize('NFC');
  if (NOT_PLAIN_ASCII.test(name)) return false;
  const root = CONTENT_ROOTS.find((r) => name.startsWith(r));
  const ext = /\.([A-Za-z0-9]+)$/.exec(name)?.[1];
  if (!root || !ext) return false;
  const parts = name.slice(root.length, -(ext.length + 1)).split('/');
  const last = parts.at(-1);
  const app = root === 'app/';
  if (!PAGE_EXT.includes(ext) && !(app && ['ts', 'js'].includes(ext))) return false;
  if (app && last !== 'page') return false;
  if (last === (app ? 'page' : 'index')) parts.pop();
  return parts.length === page.length && parts.every((x, i) => x === page[i]);
}

export function diffRisk(pagePath: string, files: readonly string[]): Risk {
  if (!files.length) return { risky: true, reason: 'The pull request lists no changed files.' };
  if (files.length >= MAX_LISTED_FILES)
    return { risky: true, reason: 'The pull request changes too many files to list them all.' };
  const path = pagePath.normalize('NFC');
  if (NOT_PLAIN_ASCII.test(path))
    return { risky: true, reason: `${pagePath} is not a plain ASCII path.` };
  const page = path.split('/').filter(Boolean);
  for (const file of files)
    if (SHARED_FILE.test(file) || !isPageFile(file, page))
      return { risky: true, reason: `${file} is not a file of the page ${pagePath}.` };
  return { risky: false, reason: `Only files of ${pagePath} changed.` };
}

export type MergeFacts = {
  allowed: boolean;
  logged: boolean;
  branch: string;
  author: string;
  expectedAuthor: string;
  headSha: string;
  ciSha: string;
  ci: 'success' | 'failure' | 'pending' | 'none';
  risk: Risk;
};

export type MergeDecision = { merge: boolean; reason: string };

export function mergeDecision(f: MergeFacts): MergeDecision {
  const no = (reason: string) => ({ merge: false, reason });
  if (!f.allowed) return no('The owner did not allow merging in the launch template.');
  if (
    !OWN_BRANCH.test(f.branch) ||
    f.branch.includes('..') ||
    !f.author ||
    f.author !== f.expectedAuthor
  )
    return no('Not a pull request opened by this agent.');
  if (!f.logged) return no('No pending change is logged for this pull request.');
  if (f.risk.risky) return no(`Needs the owner: ${f.risk.reason}`);
  if (!f.headSha || f.headSha !== f.ciSha)
    return no('The checks ran on a different commit than the one to merge.');
  if (f.ci !== 'success') return no(`CI is ${f.ci}, not success.`);
  return { merge: true, reason: 'Own pull request, not risky, CI green on the head commit.' };
}

/** One wake-up per site per hour; a failed attempt counts, so a broken runner is not hammered. */
export const dispatchDue = (lastAt: string | null, now: Date) =>
  !lastAt || now.getTime() - new Date(lastAt).getTime() >= 3_600_000;

const GITHUB_REPO = /^[\w.-]+\/[\w.-]+$/;
const GITHUB_API = 'https://api.github.com/repos/';
const isRepo = (target: string) =>
  GITHUB_REPO.test(target) && target.split('/').every((part) => part !== '.' && part !== '..');

export function runnerUrl(target: string): URL | null {
  return isRepo(target) ? new URL(`${GITHUB_API}${target}/dispatches`) : publicHttpsUrl(target);
}

/** What the owner's screen may show of a runner address: `owner/repo` or the host, never a path or query. */
export function maskRunner(target: string): string {
  if (isRepo(target)) return target;
  const url = runnerUrl(target);
  if (!url) return 'invalid address';
  const repo = url.href.startsWith(GITHUB_API) && url.pathname.split('/').slice(2, 4).join('/');
  return repo || url.host;
}

export function dispatchRequest(
  target: string,
  token: string | null,
  payload: { site: string; reason: string },
): { url: string; init: RequestInit } {
  const url = runnerUrl(target);
  if (!url) throw new Error('The runner address is not a public https address.');
  const github = isRepo(target) || url.href.startsWith(GITHUB_API);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': 'seoagentmcp',
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (!github)
    return { url: url.href, init: { method: 'POST', headers, body: JSON.stringify(payload) } };
  headers.accept = 'application/vnd.github+json';
  headers['x-github-api-version'] = '2022-11-28';
  return {
    url: url.href,
    init: {
      method: 'POST',
      headers,
      body: JSON.stringify({ event_type: 'seoagentmcp', client_payload: payload }),
    },
  };
}
