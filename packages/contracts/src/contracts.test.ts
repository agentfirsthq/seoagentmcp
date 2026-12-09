import { describe, expect, it } from 'vitest';
import { fixtureData, fixtures } from './fixtures-source.ts';
import {
  EvidenceRef,
  evidenceId,
  Site,
  Task,
  TUNING_DEFAULTS,
  Tuning,
  toolResponse,
  tuningFor,
} from './index.ts';

describe('fixtures DataSource', () => {
  it('serves every site and the three fixture sites in full', async () => {
    const sites = await fixtures.listSites();
    expect(sites.length).toBeGreaterThan(0);
    expect(new Set(sites.map((s) => s.domain)).size).toBe(sites.length);
    expect((await fixtures.listSummaries()).map((s) => s.site).sort()).toEqual(
      sites.map((s) => s.domain).sort(),
    );
    expect(sites.filter((s) => s.is_default).map((s) => s.domain)).toEqual(['trailgear.example']);
    for (const domain of ['trailgear.example', 'bakery-notes.example', 'fleetbook.example']) {
      expect(await fixtures.getSeries(domain, 'clicks')).not.toBeNull();
      expect(await fixtures.getSummary(domain)).not.toBeNull();
    }
    expect((await fixtures.listPages('trailgear.example')).length).toBeGreaterThan(0);
  });

  it('filters by site and returns null or [] for unknown ids', async () => {
    const pages = await fixtures.listPages('bakery-notes.example');
    expect(pages.every((p) => p.site === 'bakery-notes.example')).toBe(true);
    expect(await fixtures.getSite('nope.example')).toBeNull();
    expect(await fixtures.getSeries('nope.example', 'clicks')).toBeNull();
    expect(await fixtures.getTask('T-999999')).toBeNull();
    expect(await fixtures.listQueries('nope.example')).toEqual([]);
  });

  it('links tasks to their changes and verdicts', async () => {
    const tasks = await fixtures.listTasks();
    const changes = new Set((await fixtures.listChanges()).map((c) => c.id));
    const linked = tasks.filter((t) => t.change_id);
    expect(linked.length).toBeGreaterThan(0);
    expect(linked.every((t) => changes.has(t.change_id!))).toBe(true);
    expect(new Set(tasks.map((t) => t.status))).toEqual(
      new Set(['new', 'agent', 'measuring', 'done']),
    );
  });
});

describe('fixture invariants', () => {
  const d = fixtureData;
  const domains = new Set(d.sites.map((s) => s.domain));
  const unique = (ids: string[]) => expect(new Set(ids).size).toBe(ids.length);

  it('has unique ids', () => {
    unique(d.sites.map((s) => s.id));
    unique(d.tasks.map((t) => t.id));
    unique(d.changes.map((c) => c.id));
    unique(d.verdicts.map((v) => v.id));
    unique(d.alerts.map((a) => a.id));
    unique(d.agents.map((a) => a.id));
    unique(d.toolCalls.map((c) => c.id));
    unique(d.dashboards.map((x) => x.id));
  });

  it('points every row at a known site', () => {
    const rows: { site: string }[] = [
      ...d.summaries,
      ...d.series,
      ...d.pages,
      ...d.queries,
      ...d.changes,
      ...d.verdicts,
      ...d.tasks,
      ...d.alerts,
      ...d.opportunities,
    ];
    expect(rows.filter((r) => !domains.has(r.site))).toEqual([]);
    expect(d.gscProperties.filter((p) => !domains.has(p.domain))).toEqual([]);
    for (const a of d.agents) expect(a.sites.every((s) => domains.has(s))).toBe(true);
    for (const c of d.toolCalls) expect(c.site === null || domains.has(c.site)).toBe(true);
    expect(d.toolCalls.filter((c) => !d.agents.some((a) => a.id === c.client_id))).toEqual([]);
    for (const x of d.dashboards) {
      unique(x.widgets.map((w) => w.title));
      expect(x.site === null || domains.has(x.site)).toBe(true);
      expect(['me', 'system', ...d.agents.map((a) => a.id)]).toContain(x.created_by);
    }
  });

  it('keeps tasks, changes and verdicts consistent', () => {
    const changes = new Map(d.changes.map((c) => [c.id, c]));
    for (const v of d.verdicts) {
      expect(changes.get(v.change_id)?.site).toBe(v.site);
      expect(v.day).toBeLessThanOrEqual(v.window_days);
      expect(changes.get(v.change_id)?.verdict).toBe(v.outcome);
    }
    for (const t of d.tasks) {
      if (!t.change_id) continue;
      expect(changes.get(t.change_id)?.site).toBe(t.site);
    }
  });

  it('gives every task unique, well-formed evidence', () => {
    for (const t of d.tasks) {
      unique(t.evidence.map((e) => e.id));
      for (const e of t.evidence) expect(e.id.startsWith(`ev_${e.kind}_`)).toBe(true);
    }
  });

  it('ends every series on the last day with data, never on a filled-in zero', () => {
    for (const s of d.series.filter((x) => x.metric === 'impressions')) {
      const site = d.sites.find((x) => x.domain === s.site)!;
      expect(s.points.at(-1)?.date).toBe(s.period.to);
      expect(site.data_to! >= s.period.to).toBe(true);
      expect(s.points.at(-1)!.value).toBeGreaterThan(0);
    }
  });

  it('marks a site whose data stops before the period ends as stale', () => {
    for (const sum of d.summaries) {
      const site = d.sites.find((x) => x.domain === sum.site)!;
      if (sum.data_status === 'no_data' || !site.data_to) continue;
      const stale = site.data_to < sum.period.to;
      expect(sum.data_status).toBe(stale ? 'stale' : 'ok');
    }
  });
});

describe('schemas', () => {
  it('reject what the API must never send', () => {
    const site = { id: 'x', domain: 'a.b' };
    expect(Site.safeParse(site).success).toBe(false);
    expect(Task.shape.id.safeParse('42').success).toBe(false);
    expect(EvidenceRef.safeParse({ id: 'ev_bogus_aaaa', kind: 'rows', label: '' }).success).toBe(
      false,
    );
  });

  it('wrap tool data in the agent envelope', () => {
    const res = toolResponse(Site.shape.domain).parse({
      summary: 'ok',
      data: 'trailgear.example',
      evidence: [],
      next_actions: [
        { tool: 'get_summary', args: { site: 'trailgear.example' }, why: 'Start here' },
      ],
      data_status: 'ok',
      tokens: 12,
    });
    expect(res.data).toBe('trailgear.example');
  });
});

describe('evidenceId', () => {
  it('is stable for the same input whatever the key order', () => {
    const a = evidenceId('trailgear.example', 'series', { metric: 'clicks', days: 28 });
    expect(a).toBe(evidenceId('trailgear.example', 'series', { days: 28, metric: 'clicks' }));
    expect(a).toMatch(/^ev_series_[a-z2-7]{13}$/);
    expect(EvidenceRef.safeParse({ id: a, kind: 'series', label: 'Clicks' }).success).toBe(true);
  });

  it('does not collide on nested params, and ignores nested key order', () => {
    const us = evidenceId('trailgear.example', 'rows', { filter: { country: 'us' } });
    const de = evidenceId('trailgear.example', 'rows', { filter: { country: 'de' } });
    expect(us).not.toBe(de);
    const ab = evidenceId('trailgear.example', 'rows', {
      filter: { country: 'us', device: 'mobile' },
    });
    const ba = evidenceId('trailgear.example', 'rows', {
      filter: { device: 'mobile', country: 'us' },
    });
    expect(ab).toBe(ba);
    expect(evidenceId('a.b', 'rows', { l: [{ x: 1 }] })).not.toBe(
      evidenceId('a.b', 'rows', { l: [{ x: 2 }] }),
    );
  });

  it('keeps ids of flat params unchanged (fixtures reference them)', () => {
    expect(evidenceId('trailgear.example', 'series', { metric: 'clicks', days: 28 })).toBe(
      'ev_series_rupbzomyzp7ef',
    );
    expect(
      evidenceId('trailgear.example', 'rows', {
        tool: 'get_queries',
        query: 'hiking boots',
        days: 28,
      }),
    ).toBe('ev_rows_uuhgooagolpxd');
  });

  it('differs per site and per params', () => {
    const a = evidenceId('trailgear.example', 'rows', { q: 'x' });
    expect(a).not.toBe(evidenceId('bakery-notes.example', 'rows', { q: 'x' }));
    expect(a).not.toBe(evidenceId('trailgear.example', 'rows', { q: 'y' }));
  });
});

describe('tuning', () => {
  it('fills gaps from defaults and lays a site override over the global values', () => {
    const t = Tuning.parse({
      tasks: { per_site: 8 },
      sites: { 'a.com': { tasks: { cannibals: 0 }, alerts: { drop_z: -3 } } },
    });
    expect(t.budget).toEqual(TUNING_DEFAULTS.budget);
    expect(tuningFor(t, 'a.com')).toMatchObject({
      tasks: { per_site: 8, cannibals: 0, missing_pages: TUNING_DEFAULTS.tasks.missing_pages },
      alerts: { drop_z: -3, pages_watched: TUNING_DEFAULTS.alerts.pages_watched },
    });
    expect(tuningFor(t, 'b.com').tasks.cannibals).toBe(TUNING_DEFAULTS.tasks.cannibals);
  });
});
