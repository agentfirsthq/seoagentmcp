import type { SourceStatus } from '@seoagentmcp/contracts';

/** One map for a data source's status: badge tone and status-dot tone. */
export const SOURCE_TONE: Record<
  SourceStatus['status'],
  { badge: 'ok' | 'bad' | 'warn' | 'info'; dot: 'bad' | 'off' | undefined }
> = {
  ok: { badge: 'ok', dot: undefined },
  broken: { badge: 'bad', dot: 'bad' },
  revoked: { badge: 'bad', dot: 'bad' },
  backfilling: { badge: 'info', dot: 'off' },
  pending: { badge: 'warn', dot: 'off' },
};
