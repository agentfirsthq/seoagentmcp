export type Hit = { id: string; group: string; label: string; hint?: string };
export type Found<T extends Hit> = { group: string; items: T[] }[];

const PER_GROUP = 5;

function score(q: string, tokens: string[], hit: Hit): number | null {
  const label = hit.label.toLowerCase();
  const all = `${label} ${hit.hint?.toLowerCase() ?? ''}`;
  if (!tokens.every((t) => all.includes(t))) return null;
  if (label === q) return 0;
  if (label.startsWith(q)) return 1;
  if (label.split(/[\s/·.-]+/).some((w) => w.startsWith(tokens[0] ?? ''))) return 2;
  return label.includes(tokens[0] ?? '') ? 3 : 4;
}

/** Matches every word of the query against label and hint, best matches first within each group. */
export function find<T extends Hit>(query: string, pages: T[], data: T[]): Found<T> {
  const q = query.trim().toLowerCase();
  if (!q) return [{ group: pages[0]?.group ?? '', items: pages }];
  const tokens = q.split(/\s+/);
  const groups = new Map<string, { s: number; it: T }[]>();
  for (const it of [...pages, ...data]) {
    const s = score(q, tokens, it);
    if (s === null) continue;
    groups.set(it.group, [...(groups.get(it.group) ?? []), { s, it }]);
  }
  return [...groups]
    .map(([group, hits]) => ({
      group,
      best: Math.min(...hits.map((h) => h.s)),
      items: hits
        .sort((a, b) => a.s - b.s || a.it.label.length - b.it.label.length)
        .slice(0, PER_GROUP)
        .map((h) => h.it),
    }))
    .sort((a, b) => a.best - b.best)
    .map(({ group, items }) => ({ group, items }));
}
