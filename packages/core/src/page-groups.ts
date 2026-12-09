export type PageGroup = { name: string; patterns: string[] };

export const DEFAULT_GROUPS: PageGroup[] = [
  { name: 'comparison', patterns: ['/vs/', '-vs-', '/alternative', '/compare'] },
  { name: 'category', patterns: ['/best-', '/category/', '/tools/', '/for/'] },
  { name: 'templates', patterns: ['/template', '/example', '/how-to', '/guide'] },
  { name: 'blog', patterns: ['/blog/'] },
];

const OTHER = 'other';
export const STRIKING = { from: 4, to: 15 };

/** `site_context.page_groups`: one group per line, `name: /prefix, -fragment`; owner groups go first. */
export function parsePageGroups(value: string | undefined): PageGroup[] {
  const own = (value ?? '').split('\n').flatMap((line) => {
    const [name = '', rest = ''] = line.split(':').map((p) => p.trim());
    const patterns = rest
      .split(',')
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    return name && patterns.length ? [{ name: name.toLowerCase(), patterns }] : [];
  });
  return own.length ? own : DEFAULT_GROUPS;
}

export const groupOf = (path: string, groups: PageGroup[]) =>
  groups.find((g) => g.patterns.some((p) => path.toLowerCase().includes(p)))?.name ?? OTHER;

export type GroupRow = {
  group: string;
  pages: number;
  clicks: number;
  previous_clicks: number;
  impressions: number;
  position: number | null;
  striking_queries: number;
  striking_impressions: number;
};

type PageWeek = { path: string; clicks: number; prev: number; impressions: number; posw: number };
type QueryWeek = { path: string; impressions: number; position: number };

/** Week against week per group; striking queries sit at positions 4–15, where a small lift moves clicks. */
export function scoreboard(pages: PageWeek[], queries: QueryWeek[], groups: PageGroup[]) {
  const by = new Map<string, GroupRow & { posw: number }>();
  const row = (path: string) => {
    const name = groupOf(path, groups);
    let r = by.get(name);
    if (!r) {
      r = {
        group: name,
        pages: 0,
        clicks: 0,
        previous_clicks: 0,
        impressions: 0,
        position: null,
        striking_queries: 0,
        striking_impressions: 0,
        posw: 0,
      };
      by.set(name, r);
    }
    return r;
  };
  for (const p of pages) {
    const r = row(p.path);
    if (p.impressions > 0 || p.clicks > 0) r.pages++;
    r.clicks += p.clicks;
    r.previous_clicks += p.prev;
    r.impressions += p.impressions;
    r.posw += p.posw;
  }
  for (const q of queries) {
    if (q.position < STRIKING.from || q.position > STRIKING.to) continue;
    const r = row(q.path);
    r.striking_queries++;
    r.striking_impressions += q.impressions;
  }
  const order = [...groups.map((g) => g.name), OTHER];
  return [...by.values()]
    .map(({ posw, ...r }) => ({
      ...r,
      position: r.impressions ? Math.round((posw / r.impressions) * 10) / 10 : null,
    }))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}
