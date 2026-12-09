import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, type IsoDate, toIsoDate } from '../dates.ts';
import { recordAiAnswers, saveAiPrompts } from './ai-answers.ts';
import { aiOpportunities, explainAiMiss, getAiSources } from './ai-insights.ts';
import { checkVerdict, saveVerdict } from './changes.ts';
import { tenant } from './index.ts';
import { candidates } from './notify.ts';
import { findOpportunities, refreshTasks } from './opportunities.ts';
import { hasTable, purgeSites } from './test-d1.ts';

const { db, dispose } = await localDb();
const up = await hasTable(db, 'ai_prompts');

afterAll(() => dispose());

const DOMAIN = 'zzinsight.example';
const NOW = new Date('2026-12-08T10:00:00.000Z');
const TODAY = '2026-12-08';
const agent = { collector: 'agent', surface: 'ui', costUsd: 0 } as const;

describe.skipIf(!up)('AI misses against the local D1', () => {
  const t = tenant(db);
  let promptId = '';
  let siteId = '';

  beforeAll(async () => {
    await purgeSites(db, DOMAIN);
    const [site] = await db
      .insert(schema.sites)
      .values({ domain: DOMAIN, displayName: 'ZZInsight' })
      .returning({ id: schema.sites.id });
    siteId = site?.id ?? '';
    const saved = await saveAiPrompts(t, DOMAIN, [
      {
        text: 'zz test: best insight tool for agencies',
        intent: 'choose',
        query: null,
        demand: null,
      },
    ]);
    promptId = saved?.saved[0]?.id ?? '';
    await recordAiAnswers(
      t,
      DOMAIN,
      [1, 2, 3, 4].map((day) => ({
        prompt_id: promptId,
        engine: 'chatgpt' as const,
        answered_at: `2026-12-0${day}T09:00:00.000Z`,
        status: 'ok' as const,
        text: 'Rival is the best choice.',
        citations: [
          { url: 'https://zzinsight.example/guide' },
          { url: 'https://www.g2.com/categories/insight' },
        ],
        brands: [{ name: 'Rival', position: 1, recommended: true }],
      })),
      agent,
      NOW,
    );
  });

  afterAll(() => purgeSites(db, DOMAIN));

  it('names the cause when the site is cited but another brand is recommended', async () => {
    const r = await explainAiMiss(t, DOMAIN, promptId, '2026-12-08');
    expect(r).toMatchObject({ runs: 4, cause: 'cited_not_recommended' });
  });

  it('ranks the listing that names rivals and not the site in the sources', async () => {
    const r = await getAiSources(t, DOMAIN, '2026-12-08');
    expect(r?.domains[0]).toMatchObject({ domain: 'g2.com', type: 'listing' });
  });

  it('turns a cited but not recommended page into an own-page task', async () => {
    const found = await aiOpportunities(t, DOMAIN);
    expect(found.map((f) => [f.type, f.path])).toEqual([['ai_own', '/guide']]);
  });
  const addChange = async (date: string, title: string, createdAt?: string) => {
    const [row] = await db
      .insert(schema.changes)
      .values({
        siteId,
        date,
        title,
        paths: ['/guide'],
        source: 'agent',
        ...(createdAt && { createdAt }),
      })
      .returning({ id: schema.changes.id });
    return row?.id ?? '';
  };
  const addTask = async (key: string, changeId: string) => {
    await db.insert(schema.tasks).values({
      siteId,
      title: key,
      why: 'zz test',
      kind: 'opportunity',
      createdBy: 'system',
      status: 'measuring',
      key,
      changeId,
    });
    const [row] = await db.select().from(schema.tasks).where(eq(schema.tasks.key, key));
    return row;
  };

  it('gives every AI task of one page and day the verdict, with the share of answers as its metric', async () => {
    const added = await saveAiPrompts(t, DOMAIN, [
      { text: 'zz test: which insight tool replaces a spreadsheet', intent: 'choose' },
    ]);
    const other = added?.saved[0]?.id ?? '';
    const change = await addChange(
      '2026-11-01',
      'zz test: guide rewrite',
      '2026-11-01T08:00:00.000Z',
    );
    const second = await addChange('2026-11-01', 'zz test: guide faq', '2026-11-01T09:00:00.000Z');
    await addTask(`ai_own:${DOMAIN}:${promptId}`, change);
    await addTask(`ai_claim:${DOMAIN}:${other}`, second);

    const check = await checkVerdict(t, change, 28);
    expect(check?.metric).toBe('ai_share');
    expect(check).toMatchObject({ before: { hits: 0, runs: 0 }, after: { hits: 0, runs: 0 } });

    await saveVerdict(t, check as NonNullable<typeof check>);
    const tasks = await db
      .select()
      .from(schema.tasks)
      .where(like(schema.tasks.key, `ai_%:${DOMAIN}:%`));
    expect(
      tasks.filter((x) => x.changeId === change || x.changeId === second).map((x) => x.status),
    ).toEqual(['done', 'done']);
    const [saved] = await db
      .select()
      .from(schema.verdicts)
      .where(eq(schema.verdicts.changeId, change));
    expect(saved?.metric).toBe('ai_share');
  });

  it('words a hurt AI verdict as answers, never as clicks, in the revert task and the digest', async () => {
    const date = addDays(toIsoDate(new Date()), -10);
    const change = await addChange(date, 'zz test: guide cut');
    await db.insert(schema.verdicts).values({
      changeId: change,
      metric: 'ai_share',
      windowDays: 28,
      day: 28,
      before: [80, 80],
      after: [20, 20],
      pct: -0.6,
      z: -4,
      outcome: 'hurt',
      decidedAt: new Date().toISOString(),
    });
    const revert = (await findOpportunities(t, DOMAIN)).find((f) => f.type === 'revert');
    expect(revert?.why).toContain('share of AI answers');
    expect(revert?.why).toContain('−60 pp');
    expect(revert?.why).not.toMatch(/clicks/i);

    const line = (await candidates(t)).find((c) => c.domain === DOMAIN && c.kind === 'verdict');
    expect(line?.title).toContain('share of AI answers');
    expect(line?.title).toContain('−60 pp');
    expect(line?.title).not.toMatch(/clicks/i);
  });

  it('merges the prompts of one page into one task, judges it on all of them, snoozes it after an edit', async () => {
    const added = await saveAiPrompts(t, DOMAIN, [
      { text: 'zz test: insight tool with a guide for teams', intent: 'choose' },
    ]);
    await recordAiAnswers(
      t,
      DOMAIN,
      [1, 2, 3, 4].map((day) => ({
        prompt_id: added?.saved[0]?.id ?? '',
        engine: 'chatgpt' as const,
        answered_at: `2026-12-0${day}T09:00:00.000Z`,
        status: 'ok' as const,
        text: 'Rival is the best choice.',
        citations: [{ url: 'https://zzinsight.example/guide' }],
        brands: [{ name: 'Rival', position: 1, recommended: true }],
      })),
      agent,
      NOW,
    );
    const own = async (today: string) =>
      (await aiOpportunities(t, DOMAIN, today as IsoDate)).find((f) => f.type === 'ai_own');
    const task = await own(TODAY);
    expect(task?.key).toBe(`ai_own:${DOMAIN}:@/guide`);
    expect(task?.facts.filter((f) => f.label === 'Prompt')).toHaveLength(2);
    expect(task?.snooze).toBeUndefined();
    expect((await own('2026-12-30'))?.snooze?.reason).toContain('26 days old');

    const change = await addChange('2026-12-02', 'zz test: guide intro');
    await db.insert(schema.tasks).values({
      siteId,
      title: 'zz test group',
      why: 'zz test',
      kind: 'opportunity',
      createdBy: 'system',
      status: 'measuring',
      key: task?.key ?? '',
      facts: task?.facts ?? [],
      changeId: change,
    });
    const check = await checkVerdict(t, change, 28);
    expect(check).toMatchObject({ before: { runs: 2 }, after: { runs: 4 } });

    await addChange('2026-12-04', 'zz test: guide faq after the last run');
    expect((await own(TODAY))?.snooze?.until).toBe('2026-12-11');
  });

  it('points a task whose prompts moved into a page group at that task instead of calling it gone', async () => {
    const [group] = await db
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(eq(schema.tasks.key, `ai_own:${DOMAIN}:@/guide`));
    await db.insert(schema.tasks).values({
      siteId,
      title: 'zz test per-prompt task',
      why: 'zz test',
      kind: 'opportunity',
      createdBy: 'system',
      status: 'new',
      key: `ai_claim:${DOMAIN}:zz-old-prompt`,
      facts: [{ label: 'Prompt', value: 'zz test: best insight tool for agencies' }],
    });
    await refreshTasks(t, DOMAIN);
    const [old] = await db
      .select()
      .from(schema.tasks)
      .where(eq(schema.tasks.key, `ai_claim:${DOMAIN}:zz-old-prompt`));
    expect(old).toMatchObject({ status: 'dismissed', reason: `Merged into T-${group?.id}` });
  });
});

describe.skipIf(!up)('AI verdict from a site that was not seen before', () => {
  const t = tenant(db);
  const SHARE = 'zzshare.example';
  let siteId = '';

  const answers = (promptId: string, firstDay: string, days: number, own: boolean) =>
    Array.from({ length: days }, (_, i) => ({
      prompt_id: promptId,
      engine: 'chatgpt' as const,
      answered_at: `${addDays(firstDay, i)}T09:00:00.000Z`,
      status: 'ok' as const,
      text: 'Rival is the best choice.',
      citations: own ? [{ url: `https://${SHARE}/guide` }] : [],
      brands: [{ name: 'Rival', position: 1, recommended: true }],
    }));

  const verdictOf = async (keys: string[], title: string, date = '2026-11-10') => {
    const [change] = await db
      .insert(schema.changes)
      .values({ siteId, date, title, paths: ['/guide'], source: 'agent' })
      .returning({ id: schema.changes.id });
    const changeId = change?.id ?? '';
    for (const key of keys)
      await db.insert(schema.tasks).values({
        siteId,
        title: key,
        why: 'zz test',
        kind: 'opportunity',
        createdBy: 'system',
        status: 'measuring',
        key,
        changeId,
      });
    const check = await checkVerdict(t, changeId, 28);
    await saveVerdict(t, check as NonNullable<typeof check>);
    const [saved] = await db
      .select()
      .from(schema.verdicts)
      .where(eq(schema.verdicts.changeId, changeId));
    return { check, saved };
  };

  beforeAll(async () => {
    await purgeSites(db, SHARE);
    const [site] = await db
      .insert(schema.sites)
      .values({ domain: SHARE, displayName: 'ZZShare' })
      .returning({ id: schema.sites.id });
    siteId = site?.id ?? '';
  });

  afterAll(() => purgeSites(db, SHARE));

  it('stores a finite change in share when it rises from 0%', async () => {
    const added = await saveAiPrompts(t, SHARE, [
      { text: 'zz test: rise from nothing', intent: 'choose' },
    ]);
    const id = added?.saved[0]?.id ?? '';
    await recordAiAnswers(
      t,
      SHARE,
      [...answers(id, '2026-10-30', 10, false), ...answers(id, '2026-11-11', 10, true)],
      agent,
      NOW,
    );
    const { check, saved } = await verdictOf([`ai_own:${SHARE}:${id}`], 'zz test: rise');
    expect(check).toMatchObject({ outcome: 'helped', pct: 1 });
    expect(saved).toMatchObject({ metric: 'ai_share', pct: 1, outcome: 'helped' });
  });

  it('stores a zero change when the share stays at 0%', async () => {
    const added = await saveAiPrompts(t, SHARE, [
      { text: 'zz test: still nothing', intent: 'choose' },
    ]);
    const id = added?.saved[0]?.id ?? '';
    await recordAiAnswers(
      t,
      SHARE,
      [...answers(id, '2026-10-22', 10, false), ...answers(id, '2026-11-06', 10, false)],
      agent,
      NOW,
    );
    const { saved } = await verdictOf([`ai_own:${SHARE}:${id}`], 'zz test: flat', '2026-11-05');
    expect(saved).toMatchObject({ pct: 0, outcome: 'no_effect' });
  });

  it('leaves profile tasks out of the run count, and a group of only profile tasks is inconclusive', async () => {
    const added = await saveAiPrompts(t, SHARE, [
      { text: 'zz test: what is zzshare', intent: 'brand' },
    ]);
    const id = added?.saved[0]?.id ?? '';
    await recordAiAnswers(
      t,
      SHARE,
      [...answers(id, '2026-10-20', 10, false), ...answers(id, '2026-11-03', 10, true)],
      agent,
      NOW,
    );
    const mixed = await verdictOf(
      [`ai_own:${SHARE}:${id}`, `ai_fact:${SHARE}:profiles_2026-11`],
      'zz test: with profiles',
      '2026-11-02',
    );
    expect(mixed.check).toMatchObject({ before: { runs: 10 }, after: { runs: 10 } });

    const only = await verdictOf(
      [`ai_fact:${SHARE}:profiles_2026-10`],
      'zz test: only profiles',
      '2026-11-01',
    );
    expect(only.check).toMatchObject({ outcome: 'inconclusive' });
    expect(only.check?.reason).toContain('Profile tasks');
  });
});
