import { ChangeKind, IMPORT_FORMAT, IsoDate, Period, SiteImport } from '@seoagentmcp/contracts';
import { addDays, normalizePath, spikeText } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { explain } from '@seoagentmcp/explain';
import { z } from 'zod';
import { ev, evidenceLabel } from './evidence.ts';
import { pct, priorWindow, round2 } from './format.ts';
import { fail, listing, paging, respond } from './respond.ts';
import {
  noSite,
  optionalSite,
  type Scope,
  siteArg,
  siteTool,
  type Tool,
  type ToolCtx,
  today,
  tool,
} from './tool-kit.ts';

const urlArg = z.string().optional().describe('Page URL or path; omit for a site-wide change.');
const deployedAt = IsoDate.optional().describe('Go-live date, default today.');
const prArg = z
  .int()
  .positive()
  .max(1e6)
  .optional()
  .describe('PR number; without deployed_at the change waits for the merge.');
const taskId = z.string().regex(/^T-\d+$/);

/** Only the first edit of a page that day gets a verdict run; later ones share it. */
const scheduleVerdict = async (ctx: ToolCtx, c: q.LoggedChange) => {
  if (c.started && c.rep === c.id) await ctx.verdict?.(c.id);
};
const verdictLine = (c: q.LoggedChange) =>
  c.pending
    ? 'the clock starts when the pull request is merged.'
    : `first verdict on ${q.verdictDue(c.date, q.VERDICT_WINDOWS[0])}.`;
const changeData = (c: q.LoggedChange) => ({
  change_id: c.id,
  group_id: c.rep,
  created: c.created,
  pending: c.pending,
  verdict_at: c.pending ? null : q.verdictDue(c.date, q.VERDICT_WINDOWS[0]),
  final_verdict_at: c.pending ? null : q.verdictDue(c.date, q.VERDICT_WINDOWS[1]),
});

const readableTask = async (ctx: ToolCtx, scope: Scope, id: string) => {
  const task = await q.getTask(ctx.t, id);
  if (!task) return fail('not_found', `No task ${id}.`);
  if (!scope.allowed.has(task.site))
    return fail('forbidden_site', `This key does not read ${task.site}.`);
  return task;
};

const listChangesInput = z.object({
  site: siteArg,
  url: z.string().optional(),
  since: IsoDate.optional(),
  rivals: z.boolean().optional(),
  ...paging,
});
type ListChangesArgs = z.infer<typeof listChangesInput>;

const rivalPages = async (
  args: ListChangesArgs,
  ctx: ToolCtx,
  scope: Scope,
  site: string | undefined,
) => {
  const pages = (await q.listRivalPages(ctx.t, site)).filter((p) => scope.allowed.has(p.site));
  return respond(
    listing(
      site,
      pages,
      args,
      pages[0]
        ? `${pages.length} rival page(s) new, changed or ranking for our queries.`
        : 'No rival pages yet: add competitors to the site context.',
    ),
  );
};

const changeList = async (
  args: ListChangesArgs,
  ctx: ToolCtx,
  scope: Scope,
  site: string | undefined,
) => {
  const path = args.url ? normalizePath(args.url) : null;
  const list = (await q.listChanges(ctx.t, site)).filter(
    (c) =>
      scope.allowed.has(c.site) &&
      (!path || c.paths.includes(path)) &&
      (!args.since || c.date >= args.since),
  );
  const summary = list[0] ? `${list.length} change(s); latest: ${list[0].title}` : 'No changes.';
  return respond(listing(site, list, args, summary));
};

export const workTools: Tool[] = [
  siteTool({
    name: 'set_site_context',
    description:
      'Save one thing the agent learned about the site under a known key; a value a person locked comes back as context_locked.',
    input: z.object({
      key: z.enum(q.SITE_CONTEXT_KEYS),
      value: z.union([
        z.string().trim().min(1).max(2000),
        z.array(z.string().trim().min(1).max(300)).min(1).max(50),
      ]),
    }),
    write: true,
    run: async ({ key, value }, ctx, domain) => {
      if (key.startsWith('rules_')) {
        const lines = Array.isArray(value) ? value : value.split('\n');
        if (lines.length > q.RULE_LIMITS.lines || lines.some((l) => l.length > q.RULE_LIMITS.chars))
          return fail('invalid_input', 'Rules take up to 12 lines of 200 characters.');
      }
      const joined = Array.isArray(value) ? value.join('\n') : value;
      const r = await q.setSiteContext(ctx.t, domain, key, joined, ctx.key.name);
      if ('error' in r) {
        if (r.error === 'locked')
          return fail('context_locked', `A person locked ${key}; ask the owner to change it.`);
        return noSite(domain);
      }
      const reanalyzed =
        key === 'competitors' || key === 'brand_names'
          ? await q.reanalyzeAiAnswers(ctx.t, domain)
          : null;
      return respond({
        site: domain,
        summary: `Saved ${key} for ${domain}.${reanalyzed ? ` Re-read ${reanalyzed.answers} AI answer(s) and ${reanalyzed.prompts} prompt(s).` : ''}`,
        data: { entry: r.entry, reanalyzed },
      });
    },
  }),
  siteTool({
    name: 'log_change',
    write: true,
    description:
      'Records an SEO change that went live so its effect on clicks is judged 14 and 28 days later. Returns change_id for get_verdict.',
    input: z.object({
      url: urlArg,
      kind: ChangeKind,
      summary: z.string().min(3).max(200).describe('What changed, in one line.'),
      before: z.string().max(500).optional(),
      after: z.string().max(500).optional(),
      deployed_at: deployedAt,
      pr: prArg,
      commit: z.string().max(80).optional(),
      actor: z.string().max(80).optional().describe('Default: the agent name.'),
      idempotency_key: z
        .string()
        .max(120)
        .optional()
        .describe('Same key returns the first change.'),
    }),
    run: async (args, ctx, domain) => {
      const c = await q.logChange(ctx.t, {
        domain,
        path: args.url ? normalizePath(args.url) : null,
        kind: args.kind,
        summary: args.summary,
        before: args.before,
        after: args.after,
        actor: args.actor ?? ctx.key.name,
        date: args.deployed_at ?? today(),
        commit: args.commit,
        idempotencyKey: args.idempotency_key,
        pr: args.pr,
        pending: args.pr !== undefined && args.deployed_at === undefined,
      });
      await scheduleVerdict(ctx, c);
      return respond({
        site: domain,
        summary: `${c.created ? 'Logged' : 'Already logged'} ${c.id}; ${verdictLine(c)}`,
        data: changeData(c),
        next_actions: [{ tool: 'get_verdict', args: { change_id: c.id }, why: 'Progress so far' }],
      });
    },
  }),
  tool({
    name: 'list_changes',
    description: 'Changes, deploys with verdicts, newest first. rivals=true: rival pages.',
    input: listChangesInput,
    run: async (args, ctx, scope) => {
      const site = optionalSite(args.site, scope);
      if (typeof site === 'object') return site;
      return args.rivals ? rivalPages(args, ctx, scope, site) : changeList(args, ctx, scope, site);
    },
  }),
  siteTool({
    name: 'import_site_data',
    write: true,
    description: `Imports a ${IMPORT_FORMAT} bundle (schema: /import/schema.json): context, past changes, open tasks, keywords. dry_run (default) only plans; changes over 14 days old get verdicts at once.`,
    input: z.object({
      bundle: z.record(z.string(), z.unknown()).describe(`A ${IMPORT_FORMAT} bundle for this site`),
      dry_run: z.boolean().default(true),
    }),
    run: async (args, ctx, domain) => {
      if (args.bundle.format !== IMPORT_FORMAT)
        return fail('unsupported_format', `bundle.format must be ${IMPORT_FORMAT}.`);
      const parsed = SiteImport.safeParse(args.bundle);
      if (!parsed.success)
        return fail(
          'invalid_input',
          parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        );
      if (parsed.data.site !== domain)
        return fail('invalid_input', `bundle.site is ${parsed.data.site}, not ${domain}.`);
      const report = await q.importSiteData(ctx.t, parsed.data, {
        dryRun: args.dry_run,
        agent: ctx.key.name,
      });
      if (!report) return noSite(domain);
      for (const id of report.verdict_change_ids) await ctx.verdict?.(id);
      const total = (c: Record<string, number>) => Object.values(c).reduce((n, v) => n + v, 0);
      return respond({
        site: domain,
        summary: `${report.dry_run ? 'Would create' : 'Created'} ${total(report.created)}, update ${total(report.updated)}, skip ${report.skipped.length}; ${report.verdict_ready} change(s) old enough for a verdict.`,
        data: report,
        next_actions: report.dry_run
          ? [
              {
                tool: 'import_site_data',
                args: { dry_run: false },
                why: 'Send the same bundle once the owner agrees',
              },
            ]
          : [{ tool: 'list_changes', args: {}, why: 'Imported changes and their verdicts' }],
      });
    },
  }),
  tool({
    name: 'list_opportunities',
    description:
      'Open tasks by expected clicks a week, filtered by kind; kinds explained in guide topic tools.',
    input: z.object({ site: siteArg, kind: z.enum(q.OPPORTUNITY_KINDS).optional(), ...paging }),
    run: async (args, ctx, scope) => {
      const site = optionalSite(args.site, scope);
      if (typeof site === 'object') return site;
      const list = (await q.listOpportunityTasks(ctx.t, site, args.kind)).filter((o) =>
        scope.allowed.has(o.site),
      );
      const first = list[0];
      return respond({
        ...listing(
          site,
          list,
          args,
          first
            ? `${list.length} open task(s); first: ${first.title}${first.gain_week === null ? '' : `, about +${first.gain_week} clicks a week`}.`
            : 'No open tasks. They are refreshed daily from Search Console data.',
        ),
        next_actions: first
          ? [
              {
                tool: 'ship_task',
                args: { task_id: first.task_id },
                why: 'After deploying the fix, log it to get a verdict',
              },
            ]
          : [],
      });
    },
  }),
  siteTool({
    name: 'explain_change',
    description:
      'Why clicks moved on a page or site: ranked causes (own change, Google update, rankings, CTR, demand, index, site-wide, seasonality) with confidence and evidence. Default: last 28 days vs the 28 before; period sets the after window.',
    input: z.object({ url: urlArg, period: Period.optional() }),
    run: async (args, ctx, domain) => {
      const after = args.period ?? (await q.dataWindow(ctx.t)).cur;
      const path = args.url ? normalizePath(args.url) : null;
      const signal = { site: domain, path, before: priorWindow(after), after };
      const r = await explain(ctx.t, signal);
      const { d, target } = r.ctx;
      const refs = r.evidence.map((e) =>
        ev(e.site, e.kind as 'series' | 'rows', e.params, evidenceLabel(e.params)),
      );
      const top = r.causes[0];
      const where = path ?? domain;
      return respond({
        site: domain,
        summary: top
          ? `${where}, clicks ${pct(d.clicks)}: ${top.title}.`
          : r.spike
            ? `${where}, clicks ${pct(d.clicks)}: back to the usual level after a ${spikeText(r.spike)}, not a drop.`
            : `${where}, clicks ${pct(d.clicks)}: ${d.loss > 0.1 ? 'no checked cause fits' : 'no drop to explain'}.`,
        data: {
          signal,
          clicks: { before: target.before.clicks, after: target.after.clicks },
          impressions: { before: target.before.impressions, after: target.after.impressions },
          drop_shares: {
            impressions: round2(d.shares.impressions),
            position: round2(d.shares.position),
            ctr: round2(d.shares.ctr),
          },
          position: {
            fixed: d.mix.fixed === null ? null : round2(d.mix.fixed),
            query_mix: d.mix.mix === null ? null : round2(d.mix.mix),
            no_data_queries: d.mix.noData.length,
          },
          causes: r.causes,
          ruled_out: r.ruled_out,
          spike: r.spike,
        },
        evidence: refs,
        data_status: target.before.impressions || target.after.impressions ? 'ok' : 'no_data',
        next_actions: top?.next_actions ?? [],
      });
    },
  }),
  tool({
    name: 'get_verdict',
    description:
      'Verdict on a logged change: helped, hurt, no_effect, inconclusive, or measuring with the day count. Clicks are judged against what the rest of the site predicts; title and description changes on CTR. AI-answer changes: metric ai_share, pct in share points (0.15 = +15 pp).',
    input: z.object({ change_id: z.string() }),
    run: async ({ change_id }, ctx, scope) => {
      const v = await q.getVerdict(ctx.t, change_id);
      if (!v)
        return fail(
          'not_found',
          `No change ${change_id}; ids come from log_change or list_changes.`,
        );
      if (!scope.allowed.has(v.change.site))
        return fail('forbidden_site', `This key does not read ${v.change.site}.`);
      return respond({
        site: v.change.site,
        summary: `${v.change.title}: ${v.ready ? `${v.outcome}. ` : ''}${v.reason}`,
        data: v,
        data_status: v.ready ? 'ok' : 'partial',
      });
    },
  }),
  tool({
    name: 'ship_task',
    write: true,
    description:
      'Marks a task shipped: logs the change, moves it to measuring; the 28-day verdict closes it. expect: the metric judged.',
    input: z.object({
      task_id: taskId,
      summary: z.string().min(3).max(200),
      url: urlArg,
      kind: ChangeKind.default('other'),
      deployed_at: deployedAt,
      pr: prArg,
      commit: z.string().max(80).optional(),
      expect: z
        .object({ metric: z.enum(['clicks', 'ctr']), pct: z.number().min(-1).max(10) })
        .optional(),
    }),
    run: async (args, ctx, scope) => {
      const task = await readableTask(ctx, scope, args.task_id);
      if ('error' in task) return task;
      const r = await q.shipTask(
        ctx.t,
        args.task_id,
        {
          path: args.url ? normalizePath(args.url) : null,
          kind: args.kind,
          summary: args.summary,
          actor: ctx.key.name,
          date: args.deployed_at ?? today(),
          commit: args.commit,
          pr: args.pr,
          pending: args.pr !== undefined && args.deployed_at === undefined,
        },
        args.expect,
      );
      if ('error' in r) return fail('conflict', r.error);
      await scheduleVerdict(ctx, r.change);
      return respond({
        site: task.site,
        summary: `${args.task_id} is measuring; ${verdictLine(r.change)}`,
        data: { task_id: args.task_id, ...changeData(r.change) },
        next_actions: [
          { tool: 'get_verdict', args: { change_id: r.change.id }, why: 'Progress so far' },
        ],
      });
    },
  }),
  tool({
    name: 'update_task',
    write: true,
    description:
      'Moves a task: agent claims 6 h per run_id, blocked waits on the owner, snoozed until a date, dismissed closes, new reopens. blocked/dismissed need a reason; a lone comment is a note.',
    input: z.object({
      task_id: taskId,
      status: z.enum(['new', 'agent', 'blocked', 'snoozed', 'dismissed']).optional(),
      run_id: z.string().min(1).max(80).optional(),
      reason: z.string().max(300).optional(),
      until: IsoDate.optional(),
      comment: z.string().max(500).optional(),
    }),
    run: async (args, ctx, scope) => {
      const task = await readableTask(ctx, scope, args.task_id);
      if ('error' in task) return task;
      const r = await q.updateTask(
        ctx.t,
        args.task_id,
        {
          to: args.status,
          reason: args.reason,
          until: args.until,
          comment: args.comment,
          runId: args.run_id,
        },
        ctx.key.name,
      );
      if ('error' in r) return fail('conflict', r.error);
      return respond({
        site: task.site,
        summary: `${args.task_id} is ${r.status}${r.claimed_until ? ` until ${r.claimed_until}` : ''}.`,
        data: r,
        next_actions:
          r.status === 'agent'
            ? [
                {
                  tool: 'ship_task',
                  args: { task_id: args.task_id },
                  why: 'Log the edit and start the verdict',
                  after: 'the change is live',
                },
              ]
            : [],
      });
    },
  }),
  tool({
    name: 'get_board_due',
    description:
      'Daily run start: verdicts due, closed, blocked, stale claims, found since a date (default yesterday), 3 best next.',
    input: z.object({ site: siteArg, since: IsoDate.optional() }),
    run: async (args, ctx, scope) => {
      const site = optionalSite(args.site, scope);
      if (typeof site === 'object') return site;
      const due = await q.boardDue(ctx.t, site, args.since ?? addDays(today(), -1));
      const mine = <T extends { site: string }>(l: T[]) =>
        l.filter((x) => scope.allowed.has(x.site));
      const data = {
        verdicts_due: mine(due.verdicts_due),
        closed: mine(due.closed),
        blocked: mine(due.blocked),
        stale_claims: mine(due.stale_claims),
        found: mine(due.found),
        next: mine(due.next),
      };
      return respond({
        ...(site ? { site } : {}),
        summary: `${data.verdicts_due.length} verdict(s) due, ${data.closed.length} closed, ${data.blocked.length} blocked, ${data.found.length} new; next: ${data.next[0]?.title ?? 'nothing open'}.`,
        data,
      });
    },
  }),
  tool({
    name: 'review_change',
    write: true,
    description:
      'Records what happened after a verdict: kept the change, reverted it, or iterated, with an optional comment.',
    input: z.object({
      change_id: z.string(),
      outcome: z.enum(['kept', 'reverted', 'iterated']),
      comment: z.string().max(500).optional(),
    }),
    run: async (args, ctx, scope) => {
      const site = await q.changeSite(ctx.t, args.change_id);
      if (!site) return fail('not_found', `No change ${args.change_id}.`);
      if (!scope.allowed.has(site))
        return fail('forbidden_site', `This key does not read ${site}.`);
      const r = await q.reviewChange(ctx.t, args.change_id, args.outcome, args.comment);
      if (!r) return fail('not_found', `No change ${args.change_id}.`);
      return respond({
        site,
        summary: `Change ${args.change_id} marked ${args.outcome}.`,
        data: r,
      });
    },
  }),
];
