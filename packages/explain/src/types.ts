import type { Period } from '@seoagentmcp/contracts';
import type { EvidenceRecord } from '@seoagentmcp/core/queries';
import type { Mix, Parts } from './decompose.ts';

/** A movement to explain: a page (or the whole site when `path` is null), before vs after. */
export type Signal = { site: string; path: string | null; before: Period; after: Period };

export type Side = { clicks: number; impressions: number; posw: number };
export type Pair = { before: Side; after: Side };
export type PagePair = Pair & { path: string };
export type QueryPair = { query: string; before: Side | null; after: Side | null };
export type ChangeRow = {
  id: string;
  date: string;
  title: string;
  kind: string;
  paths: string[];
  outcome: string | null;
};
export type UpdateRow = { id: string; title: string; start: string; end: string | null };
export type IndexRow = {
  date: string;
  verdict: string | null;
  coverage: string | null;
  fetch: string | null;
  robots: string | null;
  google_canonical: string | null;
  user_canonical: string | null;
};

/** Sums over each window; null when the site has no rows from that source before the drop. */
export type Count = { before: number; after: number };
export type AiData = { referrals: Count | null; userFetches: Count | null };

/**
 * A rival page that moved on one of our queries. `before` and `after` are its best positions in the
 * two windows, null when no rank data exists and the match is topical (the rival changed a page
 * whose title, H1 or URL names the query).
 */
export type RivalRise = {
  query: string;
  domain: string;
  url: string;
  before: number | null;
  after: number | null;
  changes: { date: string; field: string }[];
};
export type RivalData = { rises: RivalRise[] };

export type DayRow = { date: string; clicks: number; impressions: number };
export type Data = {
  signal: Signal;
  target: Pair;
  days?: DayRow[];
  pages: PagePair[];
  queries: QueryPair[];
  changes: ChangeRow[];
  updates: UpdateRow[];
  index: { before: IndexRow | null; after: IndexRow | null };
  yearAgo: Pair | null;
  ai?: AiData;
  rivals?: RivalData;
};

export type Group = { pair: Pair; label: string };
export type Facts = {
  clicks: number | null;
  impressions: number | null;
  loss: number;
  parts: Parts;
  shares: Parts;
  mix: Mix;
  posBefore: number | null;
  posAfter: number | null;
  controls: Group[];
};
export type Ctx = Data & { d: Facts };

export type NextAction = { tool: string; args: Record<string, unknown>; why: string };
export type Hit = {
  title: string;
  confidence: number;
  impact_share: number;
  evidence: EvidenceRecord[];
  next_actions: NextAction[];
};
export type Rule = { id: string; applies: (ctx: Ctx) => boolean; check: (ctx: Ctx) => Hit | null };
export type Cause = Omit<Hit, 'evidence'> & { id: string; evidence_ids: string[] };
