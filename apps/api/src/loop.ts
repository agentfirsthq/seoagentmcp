import { IsoDate } from '@seoagentmcp/contracts';
import {
  changeRisk,
  diffRisk,
  dispatchDue,
  dispatchRequest,
  loopPrompt,
  loopRoutine,
  loopWorkflow,
  maskRunner,
  mergeDecision,
  type Risk,
  runnerUrl,
  SITE_NAME,
} from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import type { ToolCtx } from '@seoagentmcp/mcp';
import { Hono } from 'hono';
import { z } from 'zod';

// note: the wake-up is one POST per site per hour with no retry; a runner that is down misses that
// alert and the next fresh event wakes it again. A queue with retries would close the gap.
const WAKING = ['alert', 'verdict'];

// Error text never derives from the address or the response: both can carry the owner's secret path.
async function dispatchOnce(r: q.Runner, reason: string): Promise<string | null> {
  let call: ReturnType<typeof dispatchRequest>;
  try {
    call = dispatchRequest(r.url, r.token, { site: r.domain, reason });
  } catch {
    return 'invalid address';
  }
  try {
    const res = await fetch(call.url, { ...call.init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) return 'redirect refused';
    return res.ok ? null : `HTTP ${res.status}`;
  } catch {
    return 'network error';
  }
}

export async function wakeRunners(t: q.Tenant, fresh: { site: string; kind: string }[]) {
  const sites = new Set(fresh.filter((e) => WAKING.includes(e.kind)).map((e) => e.site));
  if (!sites.size) return;
  const now = new Date();
  for (const r of await q.listRunners(t)) {
    if (!sites.has(r.domain) || !dispatchDue(r.lastDispatchAt, now)) continue;
    const reason = fresh.find((e) => e.site === r.domain && WAKING.includes(e.kind))?.kind ?? '';
    await q.markDispatched(t, r.domain, await dispatchOnce(r, reason), now);
  }
}

const MergeCheck = z.object({
  site: z.string().min(1).max(253),
  pr: z.number().int().positive(),
  automerge: z.boolean().default(false),
  ci_sha: z.string().max(64),
  head_sha: z.string().max(64),
  branch: z.string().max(255),
  author: z.string().max(100),
  expected_author: z.string().max(100),
  ci: z.enum(['success', 'failure', 'pending', 'none']),
  files: z.array(z.string().max(500)).max(500).default([]),
});

// note: a pr-closed call lost after the workflow's retries leaves the change pending; sweeping pending
// changes older than a few days against the GitHub API would close that gap.
const PrClosed = z.object({
  site: z.string().min(1).max(253),
  pr: z.number().int().positive(),
  merged: z.boolean(),
  merged_at: z.string().max(40).nullish(),
});

const denied = (ctx: ToolCtx, site: string) =>
  !q.canWrite(ctx.key.scopes) || (ctx.key.sites !== null && !ctx.key.sites.includes(site));

const riskOf = (logged: Risk, path: string | null, files: string[]): Risk =>
  logged.risky || path === null ? logged : diffRisk(path, files);

async function riskOfChange(ctx: ToolCtx, site: string, c: q.PrChange, files: string[]) {
  const clicks28 = c.path ? await q.pageClicks28(ctx.t, site, c.path) : 0;
  if (clicks28 === null)
    return { risky: true, reason: `${c.path} has no Search Console data to judge it by.` };
  return riskOf(changeRisk({ kind: c.kind, path: c.path, clicks28 }), c.path, files);
}

export async function mergeCheck(ctx: ToolCtx, body: unknown) {
  const b = MergeCheck.parse(body);
  if (denied(ctx, b.site)) return { status: 403, json: { error: 'forbidden_site' } } as const;
  const found = await q.changesForPr(ctx.t, b.site, b.pr);
  const risks = await Promise.all(found.map((c) => riskOfChange(ctx, b.site, c, b.files)));
  const decision = mergeDecision({
    allowed: b.automerge,
    logged: found.some((c) => c.pending),
    branch: b.branch,
    author: b.author,
    expectedAuthor: b.expected_author,
    headSha: b.head_sha,
    ciSha: b.ci_sha,
    ci: b.ci,
    risk: risks.find((r) => r.risky) ??
      risks[0] ?? { risky: true, reason: 'No change is logged for this pull request.' },
  });
  return { status: 200, json: { ...decision, head_sha: b.head_sha } } as const;
}

export async function prClosed(ctx: ToolCtx, body: unknown) {
  const b = PrClosed.parse(body);
  if (denied(ctx, b.site)) return { status: 403, json: { error: 'forbidden_site' } } as const;
  const day = IsoDate.safeParse(b.merged_at?.slice(0, 10));
  const date = day.success ? day.data : new Date().toISOString().slice(0, 10);
  const landed = await q.landChange(
    ctx.t,
    b.site,
    b.pr,
    b.merged ? { merged: true, date } : { merged: false },
  );
  if (landed && 'changes' in landed)
    for (const c of landed.changes) if (c.rep === c.id) await ctx.verdict?.(c.id);
  return {
    status: 200,
    json: !landed
      ? { result: 'nothing_pending' }
      : 'changes' in landed
        ? { result: 'merged', change_ids: landed.changes.map((c) => c.id), date }
        : { result: 'dropped', change_ids: landed.dropped },
  } as const;
}

const Runner = z.object({
  url: z
    .string()
    .max(500)
    .refine((u) => runnerUrl(u) !== null, 'Use owner/repo or a public https address'),
  token: z.string().max(500).nullable(),
});

const Template = z.object({
  site: z.string().regex(SITE_NAME, 'Not a domain').max(253),
  agent: z.enum(['claude', 'codex']).default('claude'),
  automerge: z.boolean().default(false),
  ci: z.string().min(1).max(100).default('CI'),
  author: z.string().min(1).max(100).default('app/github-actions'),
});

type Owner = { Bindings: Env };

export const loop = new Hono<Owner>()
  .basePath('/api/loop')
  .get('/', async (c) => {
    const runners = await q.listRunners(q.tenant(createDb(c.env.DB)));
    return c.json({
      runners: runners.map(({ token, url, ...r }) => ({
        ...r,
        url: maskRunner(url),
        hasToken: token !== null,
      })),
    });
  })
  .put('/runners/:domain', async (c) => {
    const parsed = Runner.safeParse(await c.req.json());
    if (!parsed.success)
      return c.json({ error: 'bad_request', message: parsed.error.issues[0]?.message }, 400);
    const body = parsed.data;
    const saved = await q.saveRunner(q.tenant(createDb(c.env.DB)), c.req.param('domain'), body);
    return saved ? c.body(null, 204) : c.json({ error: 'site_not_found' }, 404);
  })
  .delete('/runners/:domain', async (c) => {
    await q.deleteRunner(q.tenant(createDb(c.env.DB)), c.req.param('domain'));
    return c.body(null, 204);
  })
  .post('/template', async (c) => {
    const parsed = Template.safeParse(await c.req.json());
    if (!parsed.success)
      return c.json({ error: 'bad_request', message: parsed.error.issues[0]?.message }, 400);
    const o = { ...parsed.data, origin: new URL(c.req.url).origin };
    if (!(await q.getSite(q.tenant(createDb(c.env.DB)), o.site)))
      return c.json(
        { error: 'site_not_found', message: `${o.site} is not one of your sites.` },
        404,
      );
    return c.json({
      workflow: loopWorkflow(o),
      routine: loopRoutine(o),
      prompt: loopPrompt(o.site),
    });
  });
