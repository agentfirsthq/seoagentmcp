import { describe, expect, it } from 'vitest';
import { mondayOf } from './dates.ts';
import { buildDigest, type DigestInput, type DigestSite, whyMoved } from './digest.ts';

const site = (name: string, clicks: number, before: number, impressions = 10_000): DigestSite => ({
  site: name,
  current: { clicks, impressions, ctr: 0, position: 8.4 },
  previous: { clicks: before, impressions, ctr: 0, position: 9 },
  moves: [],
});

const base: DigestInput = {
  period: { from: '2026-11-10', to: '2026-11-16' },
  compare: { from: '2026-11-03', to: '2026-11-09' },
  sites: [site('a.com', 1000, 990), site('b.com', 50, 49)],
  items: [],
  waiting: [],
  agent: { changes: 0, helped: 0, noEffect: 0, hurt: 0, prs: [] },
  appUrl: 'https://seo.example.test',
  unsubscribeUrl: 'https://seo.example.test/u/x',
};

describe('digest', () => {
  it('an empty week is one line', () => {
    expect(buildDigest(base)).toEqual({
      subject: 'Quiet week: clicks 1,050 (+1%)',
      text: 'Quiet week across 2 sites: clicks 1,050 (+1%). Nothing needs you.\n',
    });
  });

  it('one item leads the subject and carries a prompt and a Cursor link', () => {
    const d = buildDigest({
      ...base,
      sites: [
        { ...site('a.com', 1240, 1100), moves: [{ path: '/pricing', clicks: 70, before: 100 }] },
        site('b.com', 50, 49),
      ],
      items: [
        { site: 'a.com', title: '/pricing fell out of the index', detail: 'noindex since Nov 12' },
      ],
      waiting: [{ site: 'a.com', id: 'T-12', title: 'Rewrite the /docs title', gain: 40.4 }],
      agent: { changes: 4, helped: 2, noEffect: 1, hurt: 0, prs: [] },
    });
    expect(d.subject).toBe('a.com: /pricing fell out of the index');
    expect(d.text).toMatchInlineSnapshot(`
      "seoagentmcp · Nov 10–16 vs Nov 3–9

      a.com
      Clicks 1,240 (+13%) · Impressions 10,000 (+0%) · Position 8.4 (−0.6)
      Clicks rose with flat impressions: position and CTR moved, not visibility.
      Biggest moves: /pricing −30 clicks

      Needs you
      1. a.com: /pricing fell out of the index
         noindex since Nov 12
         Prompt: Use seoagentmcp on a.com: /pricing fell out of the index. Find the cause with explain_change and get_evidence, fix it, then call log_change.
         Open in Cursor: https://cursor.com/link/prompt?text=Use%20seoagentmcp%20on%20a.com%3A%20%2Fpricing%20fell%20out%20of%20the%20index.%20Find%20the%20cause%20with%20explain_change%20and%20get_evidence%2C%20fix%20it%2C%20then%20call%20log_change.

      Waiting for your yes
      - a.com T-12: Rewrite the /docs title (+40 clicks/week)

      Agent: 4 changes logged · verdicts 2 helped, 1 no effect, 0 hurt

      Quiet: b.com

      Open seoagentmcp: https://seo.example.test
      Unsubscribe: https://seo.example.test/u/x
      "
    `);
  });

  it('open agent PRs are listed, five at most, and wake a quiet week', () => {
    const prs = Array.from({ length: 6 }, (_, n) => ({
      site: 'a.com',
      pr: n + 1,
      title: `Fix ${n + 1}`,
    }));
    const text = buildDigest({ ...base, agent: { ...base.agent, prs } }).text;
    expect(text).toContain('Waiting for your merge (6)\n- a.com PR #1: Fix 1\n');
    expect(text).toContain('- a.com PR #5: Fix 5\n- and 1 more\n');
    expect(text).not.toContain('PR #6');
  });

  it('five items across five sites show three of each, the rest quiet', () => {
    const names = ['a.com', 'b.com', 'c.com', 'd.com', 'e.com'];
    const d = buildDigest({
      ...base,
      sites: names.map((n) => site(n, 100, 100)),
      items: names.map((n) => ({ site: n, title: 'clicks −40%', detail: '' })),
    });
    expect(d.text).toContain('Needs you (3 of 5)\n1. a.com');
    expect(d.text).toContain('3. c.com: clicks −40%\n');
    expect(d.text).not.toContain('4. ');
    expect(d.text).toContain('Quiet: d.com, e.com');
    expect(d.text.match(/^Clicks \d/gm)).toHaveLength(3);
  });

  it('lists items of the shown sites first, never one from a quiet site', () => {
    const item = (s: string) => ({ site: s, title: 'noindex', detail: '' });
    const d = buildDigest({
      ...base,
      sites: ['a.com', 'b.com', 'c.com', 'd.com'].map((n) => site(n, 100, 100)),
      items: [
        item('d.com'),
        item('a.com'),
        item('a.com'),
        item('b.com'),
        item('b.com'),
        item('c.com'),
        item('c.com'),
      ],
    });
    expect(d.subject).toBe('a.com: noindex');
    expect(d.text).toContain('1. a.com: noindex');
    expect(d.text).toContain('Quiet: d.com');
  });

  it('names where a move came from', () => {
    const t = (clicks: number, impressions: number) => ({
      clicks,
      impressions,
      ctr: 0,
      position: 5,
    });
    expect(whyMoved(t(120, 1000), t(100, 1010))).toMatch(/flat impressions/);
    expect(whyMoved(t(80, 800), t(100, 1000))).toMatch(/visibility shrank/);
    expect(whyMoved(t(80, 1200), t(100, 1000))).toMatch(/CTR moved against visibility/);
    expect(whyMoved(t(102, 1000), t(100, 1000))).toBe('Clicks held steady.');
  });

  it('weeks start on Monday', () => {
    expect(mondayOf('2026-11-23')).toBe('2026-11-23');
    expect(mondayOf('2026-11-29')).toBe('2026-11-23');
    expect(mondayOf('2026-11-22')).toBe('2026-11-16');
  });
});
