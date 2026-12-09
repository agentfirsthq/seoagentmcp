import { evidenceId, type Period } from '@seoagentmcp/contracts';
import type { EvidenceRecord } from '@seoagentmcp/core/queries';
import type { Signal } from './types.ts';

const record = (site: string, kind: 'rows' | 'series', params: Record<string, unknown>) =>
  ({ id: evidenceId(site, kind, params), site, kind, params }) satisfies EvidenceRecord;

export const pageRows = (site: string, path: string) =>
  record(site, 'rows', { tool: 'get_pages', filter: path.toLowerCase() });
export const queryRows = (site: string, query: string) =>
  record(site, 'rows', { tool: 'get_queries', filter: query.toLowerCase() });
export const clicksSeries = (site: string, p: Period) =>
  record(site, 'series', { metric: 'clicks', from: p.from, to: p.to });
export const subject = (s: Signal) =>
  s.path ? pageRows(s.site, s.path) : clicksSeries(s.site, { from: s.before.from, to: s.after.to });

export const pct = (x: number | null) =>
  x === null ? 'n/a' : `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))}%`;
export const pos = (x: number | null) => (x === null ? 'n/a' : x.toFixed(1));
export const where = (s: Signal) => s.path ?? s.site;
