import { change } from './decompose.ts';
import type { Group, PagePair, Pair, Side } from './types.ts';

const MIN_PEERS = 3;

const add = (a: Side, b: Side): Side => ({
  clicks: a.clicks + b.clicks,
  impressions: a.impressions + b.impressions,
  posw: a.posw + b.posw,
});
const zero: Side = { clicks: 0, impressions: 0, posw: 0 };
const sumPairs = (ps: Pair[]): Pair => ({
  before: ps.map((p) => p.before).reduce(add, zero),
  after: ps.map((p) => p.after).reduce(add, zero),
});

/** Control groups for a page: the rest of the site, and pages in the same folder (its template). */
export function controls(pages: PagePair[], path: string | null): Group[] {
  if (!path) return [];
  const rest = pages.filter((p) => p.path !== path);
  const dir = path.slice(0, path.lastIndexOf('/') + 1);
  const peers = dir.length > 1 ? rest.filter((p) => p.path.startsWith(dir)) : [];
  return [
    { pair: sumPairs(rest), label: 'the rest of the site' },
    ...(peers.length >= MIN_PEERS ? [{ pair: sumPairs(peers), label: `other ${dir} pages` }] : []),
  ];
}

/** Share of pages with at least `min` clicks before whose clicks fell by `drop` or more. */
export function breadth(pages: PagePair[], min = 5, drop = 0.2) {
  const big = pages.filter((p) => p.before.clicks >= min);
  const hit = big.filter((p) => (change(p.before.clicks, p.after.clicks) ?? 0) <= -drop);
  return big.length >= MIN_PEERS ? hit.length / big.length : 0;
}
