import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import {
  type DonorRow,
  donorCandidates,
  LINK_NEW_PAGE,
  linksTo,
  pickDonors,
} from '../link-donors.ts';
import { stem, words } from '../missing-page.ts';
import { normalizePath } from '../normalize-path.ts';
import { dataWindow, rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

// A shipped missing_page task turns into a link_new_page task: the new page needs links from the
// site's own pages that already rank for its words. Each task fetches at most LINK_NEW_PAGE.fetches
// pages; its donors are fetched again a day after it is shipped.
const PREFIX = 'link_new_page:';

async function fetchHtml(url: string, fetcher: typeof fetch): Promise<string | null> {
  try {
    const res = await fetcher(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
      headers: { 'user-agent': 'seoagentmcp link check' },
    });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

const needed = (donors: number) => Math.min(LINK_NEW_PAGE.minLinks, donors);

// note: only a shipped missing_page task starts this, a new path in the sitemap does not: sitemap
// URLs are not stored yet; add that trigger once the index check keeps them.
export async function linkNewPages(t: Tenant, fetcher: typeof fetch = fetch) {
  const shipped = await rows<{
    site_id: string;
    domain: string;
    key: string;
    facts: string;
    paths: string;
    gain: number | null;
  }>(
    t,
    sql`select k.site_id, s.domain, k.key, k.facts, c.paths, k.gain from tasks k
      join sites s on s.id = k.site_id join changes c on c.id = k.change_id
      where k.site_id in ${ownedSites(t)} and k.key like 'missing_page:%'
        and k.status in ('measuring', 'done') and c.pending = 0
        and not exists (select 1 from tasks l
          where l.key = ${PREFIX} || substr(k.key, length('missing_page:') + 1))`,
  );
  if (!shipped.length) return { created: 0 };
  const { cur } = await dataWindow(t);
  let created = 0;
  for (const k of shipped) {
    const facts = JSON.parse(k.facts) as { label: string; value: string }[];
    const fact = (label: string) => facts.find((f) => f.label === label)?.value ?? '';
    const keyPath = k.key.slice(`missing_page:${k.domain}`.length);
    const path = normalizePath((JSON.parse(k.paths) as string[])[0] ?? keyPath);
    const topic = words(fact('Queries') || path);
    const origin = `https://${k.domain}`;
    if (!topic.length || !(await fetchHtml(`${origin}${path}`, fetcher))) continue;

    const like = [...new Set(topic.map(stem))].map((s) => sql`query like ${`%${s}%`}`);
    const found = await rows<DonorRow>(
      t,
      sql`select path, query, sum(impressions) impressions, sum(position * impressions) posw
        from gsc_daily where site_id = ${k.site_id} and date between ${cur.from} and ${cur.to}
          and (${sql.join(like, sql` or `)})
        group by 1, 2`,
    );
    const candidates = donorCandidates(found, topic, path);
    const html = new Map(
      await Promise.all(
        candidates.map(
          async (c) => [c.path, await fetchHtml(`${origin}${c.path}`, fetcher)] as const,
        ),
      ),
    );
    const donors = pickDonors(candidates, html, origin, path, topic);
    if (!donors.length) continue;
    const at = new Date().toISOString();
    await t.db
      .insert(schema.tasks)
      .values({
        siteId: k.site_id,
        key: `${PREFIX}${k.domain}${path}`,
        kind: 'opportunity',
        status: 'new',
        createdBy: 'system',
        action: 'Hand to agent',
        title: `Link to ${path} from ${donors.length} ${donors.length === 1 ? 'page' : 'pages'}`,
        why: `${path} is live and no page links to it yet. ${donors.length === 1 ? 'This page gets' : 'These pages get'} impressions for its queries; a link from each helps Google find the new page and see what it is about.`,
        facts: [
          { label: 'New page', value: path },
          { label: 'Donors', value: donors.map((d) => d.path).join(', ') },
          { label: 'Links needed', value: String(needed(donors.length)) },
        ],
        pages: donors,
        gain: k.gain,
        timeline: [{ who: 'system', at, text: `Found after ${path} shipped.` }],
      })
      .onConflictDoNothing();
    created++;
  }
  return { created };
}

/** Rechecks shipped link tasks a day later: done at enough links, back to the board otherwise. */
export async function checkNewPageLinks(t: Tenant, fetcher: typeof fetch = fetch) {
  const since = new Date(Date.now() - LINK_NEW_PAGE.recheckDays * 86_400_000).toISOString();
  const due = await rows<{
    id: number;
    domain: string;
    key: string;
    pages: string;
    timeline: string;
  }>(
    t,
    sql`select k.id, s.domain, k.key, k.pages, k.timeline from tasks k
      join sites s on s.id = k.site_id join changes c on c.id = k.change_id
      where k.site_id in ${ownedSites(t)} and k.key like ${`${PREFIX}%`}
        and k.status = 'measuring' and c.pending = 0 and c.created_at <= ${since}`,
  );
  const tk = schema.tasks;
  let closed = 0;
  for (const k of due) {
    const path = k.key.slice(`${PREFIX}${k.domain}`.length);
    const origin = `https://${k.domain}`;
    const donors = JSON.parse(k.pages) as (typeof tk.$inferSelect)['pages'];
    const pages = await Promise.all(
      donors.map(async (d) => {
        const html = await fetchHtml(`${origin}${d.path}`, fetcher);
        return { ...d, linked: !!html && linksTo(html, `${origin}${d.path}`, path) };
      }),
    );
    const linked = pages.filter((d) => d.linked);
    const done = linked.length >= needed(pages.length);
    const missing = pages.filter((d) => !d.linked).map((d) => d.path);
    const at = new Date().toISOString();
    const text = done
      ? `Links found on ${linked.length} of ${pages.length} pages.`
      : `Links found on ${linked.length} of ${pages.length} pages; still missing on ${missing.join(', ')}.`;
    await t.db
      .update(tk)
      .set({
        status: done ? 'done' : 'new',
        pages,
        updatedAt: at,
        timeline: [...(JSON.parse(k.timeline) as []), { who: 'system', at, text }],
      })
      .where(eq(tk.id, k.id));
    if (done) closed++;
  }
  return { checked: due.length, closed };
}
