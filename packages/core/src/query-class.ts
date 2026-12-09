import { isBrandPrompt } from './ai-answers.ts';
import { expectedCtr } from './ctr.ts';

export type QueryClass = 'brand' | 'homonym' | 'definition' | 'generic';
export type QueryRow = { query: string; clicks: number; impressions: number; position: number };

const DEFINITION =
  /^(what|who|define)\b|\b(meaning|definition|what is|what are|что такое|что значит|значение)\b/i;

// A brand-named query the site ranks for on page one yet almost nobody clicks is a common word that
// shares the brand name (a homonym): those searchers want something else.
const HOMONYM = { maxPosition: 10, minImpressions: 50, ctrShare: 0.25 };

// Share of the position curve each class earns: definitions are answered on the results page,
// homonym searchers are not looking for the site at all, brand searchers click it first.
const CTR_SHARE: Record<QueryClass, number> = {
  brand: 1.5,
  homonym: 0,
  definition: 0.5,
  generic: 1,
};

export function classifyQuery(r: QueryRow, terms: string[]): QueryClass {
  if (terms.length && isBrandPrompt(r.query, { terms })) {
    const ctr = r.impressions ? r.clicks / r.impressions : 0;
    return r.position <= HOMONYM.maxPosition &&
      r.impressions >= HOMONYM.minImpressions &&
      ctr < expectedCtr(r.position) * HOMONYM.ctrShare
      ? 'homonym'
      : 'brand';
  }
  return DEFINITION.test(r.query) ? 'definition' : 'generic';
}

/** Expected page CTR from its query mix; impressions with no query row (anonymized) take the page curve. */
export function expectedPageCtr(
  page: { impressions: number; position: number },
  queries: QueryRow[],
  terms: string[],
): number {
  if (!page.impressions) return 0;
  let covered = 0;
  let clicks = 0;
  for (const q of queries) {
    covered += q.impressions;
    clicks +=
      q.impressions * Math.min(0.9, expectedCtr(q.position) * CTR_SHARE[classifyQuery(q, terms)]);
  }
  const hidden = Math.max(0, page.impressions - covered);
  return (clicks + hidden * expectedCtr(page.position)) / Math.max(page.impressions, covered);
}
