import { ANSWER_STATUSES, ENGINES, type Engine, INTENTS } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { fail, respond } from './respond.ts';
import { noSite, siteTool, type Tool, type ToolCtx, today } from './tool-kit.ts';

const isEngine = (e: string): e is Engine => (ENGINES as readonly string[]).includes(e);
const DEFAULT_ENGINES = ['chatgpt', 'perplexity', 'gemini', 'google_ai_mode'];

const CAPTURE = {
  steps: [
    'Open a fresh session of the engine: new chat, no memory, no custom instructions.',
    'Ask the prompt text as written; do not rephrase.',
    'Copy the answer text verbatim and every cited source as a full URL.',
    'Send each run to record_ai_answers with status ok, or failed, timeout, signed_out when you could not get an answer.',
  ],
  limits:
    'A logged-in account personalizes answers: send logged_in and locale. Automating some assistants can break their terms; the risk is on the owner’s account, so never sign in or solve a CAPTCHA for them.',
  default_engines: `${DEFAULT_ENGINES.join(', ')}; engines takes a comma-separated list instead.`,
};

const explainMiss = async (ctx: ToolCtx, domain: string, promptId: string) => {
  const r = await q.explainAiMiss(ctx.t, domain, promptId, today(), { fetcher: fetch });
  if (!r) return noSite(domain);
  if ('error' in r) return fail('not_found', r.error);
  return respond({
    site: domain,
    summary: r.cause
      ? `Cause: ${r.cause}; the site shows in ${r.visible} of ${r.runs} answer(s).`
      : r.runs
        ? 'The site shows in every answer.'
        : 'No ok answers for this prompt yet.',
    data: r,
    data_status: r.runs ? 'ok' : 'no_data',
    next_actions: r.task_kind
      ? [
          {
            tool: 'list_opportunities',
            args: { site: domain, kind: r.task_kind },
            why: 'The task for this cause',
          },
        ]
      : [],
  });
};

const citedSources = async (
  ctx: ToolCtx,
  domain: string,
  sources: 'all' | (typeof INTENTS)[number],
) => {
  const r = await q.getAiSources(ctx.t, domain, today(), sources === 'all' ? undefined : sources);
  if (!r) return noSite(domain);
  return respond({
    site: domain,
    summary: r.domains.length
      ? `${r.domains.length} cited domain(s) over ${r.prompts} prompt(s); first: ${r.domains[0]?.domain}.`
      : 'No citations collected yet.',
    data: r,
    data_status: r.domains.length ? 'ok' : 'no_data',
  });
};

const share = (n: number | null) => (n === null ? 'n/a' : `${Math.round(n * 100)}%`);

const visibilityReport = async (ctx: ToolCtx, domain: string) => {
  const r = await q.getAiVisibility(ctx.t, domain, today());
  if (!r) return noSite(domain);
  const h = r.headline.non_brand;
  return respond({
    site: domain,
    summary: r.answers
      ? `Latest answer per prompt and engine, last checked ${r.checked_at}${r.stale ? ' (stale, re-run due prompts)' : ''}; non-brand: shown in ${share(h.visible_share)} of ${h.ok} ok answer(s), collection coverage ${share(h.coverage)}.`
      : 'No AI answers yet; call get_ai_prompts_due.',
    data: { ...r, sources: undefined, prompts: r.prompts.slice(0, 30) },
    data_status: r.answers ? 'ok' : 'no_data',
    next_actions: r.stale
      ? [{ tool: 'get_ai_prompts_due', args: { site: domain }, why: 'Answers are stale' }]
      : r.answers
        ? [
            {
              tool: 'get_ai_visibility',
              args: { site: domain, sources: 'all' },
              why: 'Where the assistants look',
            },
          ]
        : [{ tool: 'get_ai_prompts_due', args: { site: domain }, why: 'Collect answers' }],
  });
};

export const aiTools: Tool[] = [
  siteTool({
    name: 'get_ai_prompts_due',
    description: 'Due AI answer runs; capture each as data.capture says, then record_ai_answers.',
    input: z.object({ engines: z.string().optional().describe('Comma-separated') }),
    run: async (args, ctx, domain) => {
      const asked =
        args.engines === undefined ? DEFAULT_ENGINES : args.engines.split(',').map((e) => e.trim());
      const unknown = asked.filter((e) => !isEngine(e));
      if (unknown.length)
        return fail(
          'invalid_input',
          `Unknown engines: ${unknown.map((e) => e || '(empty)').join(', ')}. Valid: ${ENGINES.join(', ')}.`,
        );
      const due = await q.aiRunsDue(ctx.t, domain, {
        engines: ENGINES.filter((e) => asked.includes(e)),
        collector: 'agent',
        now: new Date().toISOString(),
        limit: 20,
      });
      return respond({
        site: domain,
        summary: due?.length
          ? `${due.length} run(s) due.`
          : 'Nothing due; with no prompts yet, call suggest_ai_prompts.',
        data: { due: due ?? [], ...(due?.length ? { capture: CAPTURE } : {}) },
        next_actions: due?.length
          ? [
              {
                tool: 'record_ai_answers',
                args: { site: domain },
                why: 'Send the collected answers',
              },
            ]
          : [{ tool: 'suggest_ai_prompts', args: { site: domain }, why: 'Draft prompts to track' }],
      });
    },
  }),
  siteTool({
    name: 'record_ai_answers',
    write: true,
    description:
      'Saves captured AI answers; only ok counts. brands in answer order. claims: wrong statements about the product, by fact_key.',
    input: z.object({
      answers: z
        .array(
          z.object({
            prompt_id: z.string(),
            engine: z.string().max(20),
            model: z.string().max(80).optional(),
            answered_at: z.string(),
            status: z.enum(ANSWER_STATUSES),
            text: z.string().max(20000).optional(),
            citations: z.array(z.string().max(2048)).max(50),
            brands: z
              .array(z.object({ name: z.string().max(80), recommended: z.boolean() }))
              .max(30)
              .optional(),
            claims: z
              .array(
                z.object({
                  text: z.string().max(300),
                  fact_key: z.string().max(60),
                  source_url: z.string().max(2048).optional(),
                }),
              )
              .max(10)
              .optional(),
            logged_in: z.boolean().optional(),
            locale: z.string().max(12).optional(),
          }),
        )
        .max(40),
    }),
    run: async (args, ctx, domain) => {
      const unknown = args.answers.find((a) => !isEngine(a.engine));
      if (unknown)
        return fail(
          'invalid_input',
          `Unknown engine "${unknown.engine}". Valid: ${ENGINES.join(', ')}.`,
        );
      const answers = args.answers.map(({ brands, citations, engine, claims, ...rest }) => ({
        ...rest,
        engine: engine as Engine,
        ...(claims ? { claims: claims.map((c) => ({ ...c, verdict: 'wrong' })) } : {}),
        citations: citations.map((url) => ({ url })),
        ...(brands ? { brands: brands.map((b, position) => ({ ...b, position })) } : {}),
      }));
      const r = await q.recordAiAnswers(ctx.t, domain, answers, {
        collector: 'agent',
        surface: 'ui',
        costUsd: 0,
      });
      if (!r) return noSite(domain);
      return respond({
        site: domain,
        summary: `Saved ${r.saved} answer(s)${r.rejected.length ? `, rejected ${r.rejected.length}` : ''}.`,
        data: r,
      });
    },
  }),
  siteTool({
    name: 'suggest_ai_prompts',
    write: true,
    description:
      'Draft AI prompts from context and Search Console; save confirmed ones. questions: buyer wording.',
    input: z.object({
      questions: z
        .array(
          z.object({
            text: z.string().max(300),
            source: z.enum(['sales', 'support', 'community', 'other']),
          }),
        )
        .max(30)
        .optional(),
      save: z
        .array(
          z.object({
            text: z.string().max(300),
            intent: z.enum(INTENTS),
            origin: z.enum(['observed', 'generated']).optional(),
            source: z.enum(['gsc', 'context', 'sales', 'support', 'community', 'other']).optional(),
            segment: z.string().max(80).optional(),
            locales: z.array(z.string().max(12)).max(5).optional(),
          }),
        )
        .max(40)
        .optional(),
    }),
    run: async (args, ctx, domain) => {
      const saved = args.save?.length ? await q.saveAiPrompts(ctx.t, domain, args.save) : null;
      const s = await q.suggestAiPrompts(ctx.t, domain, args.questions);
      if (!s) return noSite(domain);
      return respond({
        site: domain,
        summary: `${saved ? `Saved ${saved.saved.length}. ` : ''}${s.drafts.length} draft(s); ${s.saved} tracked.`,
        data: { ...(saved ? { saved } : {}), drafts: s.drafts.slice(0, 30) },
        next_actions: [
          { tool: 'get_ai_prompts_due', args: { site: domain }, why: 'Collect answers' },
        ],
      });
    },
  }),
  siteTool({
    name: 'get_ai_visibility',
    description:
      'AI answer visibility: share of answers naming or citing the site (non-brand first), share of voice, new rivals, wrong claims. prompt_id: why it misses.',
    input: z.object({
      prompt_id: z.string().optional(),
      sources: z.enum(['all', ...INTENTS]).optional(),
    }),
    run: (args, ctx, domain) => {
      if (args.prompt_id) return explainMiss(ctx, domain, args.prompt_id);
      if (args.sources) return citedSources(ctx, domain, args.sources);
      return visibilityReport(ctx, domain);
    },
  }),
];
