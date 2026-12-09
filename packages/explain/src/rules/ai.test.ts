import { describe, expect, it } from 'vitest';
import { analyze, runRules } from '../engine.ts';
import type { AiData, Data } from '../types.ts';
import { RULES } from './index.ts';

const side = (clicks: number, impressions: number, position: number) => ({
  clicks,
  impressions,
  posw: position * impressions,
});
const target = { before: side(100, 2000, 3), after: side(50, 2000, 3) };
const data = (ai?: AiData, kind?: string): Data => ({
  signal: {
    site: 'acme.com',
    path: '/pricing',
    before: { from: '2026-10-01', to: '2026-10-14' },
    after: { from: '2026-10-15', to: '2026-10-28' },
  },
  target,
  pages: [],
  queries: [{ query: 'pricing', ...target }],
  changes: kind
    ? [{ id: 'c1', date: '2026-10-14', title: 'WAF rule', kind, paths: [], outcome: null }]
    : [],
  updates: [],
  index: { before: null, after: null },
  yearAgo: null,
  ...(ai ? { ai } : {}),
});
const run = (d: Data) => runRules(analyze(d), RULES);

describe('AI source rules', () => {
  it('stay silent without their source, not ruled out', () => {
    const r = run(data());
    expect(r.causes[0]?.id).toBe('ctr_drop');
    expect(r.ruled_out).not.toContain('ai_answers_shift');
    expect(r.ruled_out).not.toContain('ai_crawler_blocked');
  });

  it('ai_answers_shift outranks ctr_drop when AI referrals grow per day', () => {
    const r = run(data({ referrals: { before: 10, after: 20 }, userFetches: null }));
    expect(r.causes.map((c) => c.id).slice(0, 2)).toEqual(['ai_answers_shift', 'ctr_drop']);
    expect(
      run(data({ referrals: { before: 10, after: 11 }, userFetches: null })).ruled_out,
    ).toContain('ai_answers_shift');
  });

  it('ai_crawler_blocked fires when user fetches fall to zero, stronger after a blocking change', () => {
    const ai = { referrals: null, userFetches: { before: 12, after: 0 } };
    const cause = (d: Data) => run(d).causes.find((c) => c.id === 'ai_crawler_blocked');
    expect(cause(data(ai))?.confidence).toBe(0.5);
    expect(cause(data(ai, 'other'))).toMatchObject({ confidence: 0.8, impact_share: 1 });
    expect(cause(data({ ...ai, userFetches: { before: 12, after: 1 } }))).toBeUndefined();
  });
});
