import { describe, expect, it } from 'vitest';
import { fetchSearchUpdates, parseIncidents } from './search-updates.ts';

// incidents.json as served 2026-11: extra fields are ignored, end is absent while a rollout runs.
const FEED = [
  {
    id: 'AXrqxXXdtSjj3672ux7X',
    begin: '2026-11-24T15:02:00+00:00',
    external_desc: 'December 2026 core update',
    service_name: 'Ranking',
    severity: 'low',
    created_by: 'Google',
  },
  {
    id: 'finished',
    begin: '2026-10-01T09:00:00+00:00',
    end: '2026-10-15T12:00:00+00:00',
    external_desc: 'October 2026 spam update',
    service_name: 'Ranking',
    severity: 'medium',
  },
  { id: 'missing-title', begin: '2026-11-01T00:00:00+00:00', service_name: 'Ranking' },
  'garbage',
];

describe('parseIncidents', () => {
  it('keeps an ongoing incident with endDate null', () => {
    const [ongoing] = parseIncidents(FEED);
    expect(ongoing).toEqual({
      id: 'AXrqxXXdtSjj3672ux7X',
      service: 'Ranking',
      title: 'December 2026 core update',
      startDate: '2026-11-24',
      endDate: null,
      impact: 'low',
    });
  });

  it('keeps a finished incident with both dates', () => {
    const [, finished] = parseIncidents(FEED);
    expect(finished).toEqual({
      id: 'finished',
      service: 'Ranking',
      title: 'October 2026 spam update',
      startDate: '2026-10-01',
      endDate: '2026-10-15',
      impact: 'medium',
    });
  });

  it('skips malformed items', () => {
    expect(parseIncidents(FEED)).toHaveLength(2);
  });

  it('returns [] for non-array input', () => {
    expect(parseIncidents({})).toEqual([]);
    expect(parseIncidents(null)).toEqual([]);
  });
});

describe('fetchSearchUpdates', () => {
  it('parses the fetched feed', async () => {
    const fetcher = (async () => Response.json(FEED)) as typeof fetch;
    expect(await fetchSearchUpdates(fetcher)).toHaveLength(2);
  });

  it('throws with the status when the feed is not ok', async () => {
    const fetcher = (async () => new Response('', { status: 503 })) as typeof fetch;
    await expect(fetchSearchUpdates(fetcher)).rejects.toThrow('503');
  });
});
