import { type EvidenceRef, evidenceId, type Period } from '@seoagentmcp/contracts';
import type * as q from '@seoagentmcp/core/queries';

const registered = new WeakMap<EvidenceRef, q.EvidenceRecord>();
/** The site and params behind a ref built by `ev`, saved so get_evidence can expand its id. */
export const evidenceRecord = (ref: EvidenceRef) => registered.get(ref);

export const ev = (
  site: string,
  kind: 'series' | 'rows',
  params: Record<string, unknown>,
  label: string,
): EvidenceRef => {
  const ref = { id: evidenceId(site, kind, params), kind, label };
  registered.set(ref, { id: ref.id, site, kind, params });
  return ref;
};

export const evidenceLabel = (p: Record<string, unknown>) =>
  p.metric
    ? `Daily ${p.metric} ${p.from}..${p.to}`
    : `${p.tool === 'get_pages' ? 'Page' : 'Query'} ${p.filter}, 28 days`;

export const clicksSeries = (domain: string, p: Period) =>
  ev(domain, 'series', { metric: 'clicks', ...p }, `Daily clicks ${p.from}..${p.to}`);
