/// <reference path="./raw.d.ts" />
import { type DataStatus, type ErrorCode, Period, type Site } from '@seoagentmcp/contracts';
import { daysBetween } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { fail, respond } from './respond.ts';
import apiTypes from './seo-api.d.ts?raw';
import { resolveSite } from './site.ts';
import type { Scope, ToolCtx } from './tool-kit.ts';

export const API_TYPES: string = apiTypes;

const LIMITS = {
  wallMs: 5000,
  cpuMs: 2000,
  calls: 200,
  tokens: 4000,
  rows: 20_000,
  runRows: 50_000,
};

export type Sandbox = (job: {
  source: string;
  call: (method: string, args: unknown) => Promise<unknown>;
  cpuMs: number;
}) => Promise<unknown>;

const STATUS_ORDER: DataStatus[] = ['ok', 'partial', 'stale', 'backfilling', 'no_data'];
const worst = (a: DataStatus, b: DataStatus) =>
  STATUS_ORDER.indexOf(a) >= STATUS_ORDER.indexOf(b) ? a : b;

export function readStatus(site: Site, period: Period | null, today: string): DataStatus {
  const gsc = site.sources.find((s) => s.kind === 'gsc');
  if (gsc?.status === 'backfilling') return 'backfilling';
  if (!site.data_to) return 'no_data';
  const lagging = daysBetween(site.data_to, today) > 4;
  if (period ? period.to > site.data_to : lagging) return lagging ? 'stale' : 'partial';
  return 'ok';
}

class SeoError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const withSite = { site: z.string().optional() };
const range = Period.extend(withSite).refine((p) => p.from <= p.to, 'from is after to');
const cut = range.and(
  z.object({
    contains: z.string().max(200).optional(),
    limit: z.int().min(1).max(5000).default(1000),
  }),
);
const siteOnly = z.object(withSite).default({});

const only = (keys: string[]) => (list: object[]) =>
  list.map((row) => Object.fromEntries(keys.map((k) => [k, (row as Record<string, unknown>)[k]])));
const changeFields = only(['id', 'date', 'title', 'note', 'paths', 'source', 'verdict']);
const verdictFields = only([
  'change_id',
  'metric',
  'window_days',
  'day',
  'before',
  'after',
  'expected',
  'pct',
  'z',
  'outcome',
]);
const alertFields = only(['kind', 'metric', 'detail', 'cause', 'sent_at']);

/**
 * The `seo` API of one run. Sites come from the key's scope, never from the code; the counters and
 * the worst status live here so the code cannot reset them.
 */
type HostScope = Omit<Scope, 'sites'> & { sites: Site[] };

export function createSeoHost(ctx: ToolCtx, scope: HostScope, defaultSite: string | undefined) {
  const state = {
    calls: 0,
    status: 'ok' as DataStatus,
    denied: null as SeoError | null,
    over: null as string | null,
    rows: 0,
    closed: false,
  };
  const today = () => new Date().toISOString().slice(0, 10);

  const pick = (requested: string | undefined, period: Period | null) => {
    const choice = resolveSite(requested ?? defaultSite, [...scope.allowed], scope.all);
    if ('error' in choice) {
      const err = new SeoError(choice.error.code, choice.error.message);
      state.denied ??= err;
      throw err;
    }
    const site = scope.sites.find((s) => s.domain === choice.site);
    if (site) state.status = worst(state.status, readStatus(site, period, today()));
    return choice.site;
  };

  const methods: Record<string, (raw: unknown) => Promise<unknown>> = {
    sites: async () => {
      for (const s of scope.sites) state.status = worst(state.status, readStatus(s, null, today()));
      return scope.sites.map((s) => ({
        site: s.domain,
        data_from: s.data_from,
        data_to: s.data_to,
        data_status: readStatus(s, null, today()),
      }));
    },
    siteDaily: async (raw) => {
      const a = range.parse(raw);
      return q.getSiteDaily(ctx.t, pick(a.site, a), a);
    },
    pages: async (raw) => {
      const a = cut.parse(raw);
      return q.getPagesIn(ctx.t, { ...a, domain: pick(a.site, a), period: a });
    },
    pageDaily: async (raw) => {
      const a = range.and(z.object({ contains: z.string().max(200).optional() })).parse(raw);
      const list = await q.getPageDaily(ctx.t, {
        domain: pick(a.site, a),
        period: a,
        contains: a.contains,
        limit: LIMITS.rows + 1,
      });
      if (list.length > LIMITS.rows)
        throw new SeoError(
          'query_limit',
          `pageDaily has more than ${LIMITS.rows} rows: narrow the period or use contains.`,
        );
      return list;
    },
    queries: async (raw) => {
      const a = cut.parse(raw);
      return q.getQueriesIn(ctx.t, { ...a, domain: pick(a.site, a), period: a });
    },
    changes: async (raw) =>
      changeFields(await q.listChanges(ctx.t, pick(siteOnly.parse(raw).site, null))),
    verdicts: async (raw) =>
      verdictFields(await q.listVerdicts(ctx.t, pick(siteOnly.parse(raw).site, null))),
    alerts: async (raw) =>
      alertFields(await q.listAlerts(ctx.t, pick(siteOnly.parse(raw).site, null))),
    indexCoverage: async (raw) => q.getIndexCoverage(ctx.t, pick(siteOnly.parse(raw).site, null)),
    scoreboard: async (raw) => q.getScoreboard(ctx.t, pick(siteOnly.parse(raw).site, null)),
    indexNowPushes: async (raw) => {
      const site = await q.getSite(ctx.t, pick(siteOnly.parse(raw).site, null));
      return site ? q.listIndexNowPushes(ctx.t, site.id) : [];
    },
    launchSignals: async (raw) => q.listLaunchSignals(ctx.t, pick(siteOnly.parse(raw).site, null)),
    backlinks: async (raw) => q.listBacklinks(ctx.t, pick(siteOnly.parse(raw).site, null)),
  };

  const invokeMethod = async (method: string, args: unknown) => {
    if (state.closed) throw new SeoError('query_timeout', 'The run has ended.');
    if (++state.calls > LIMITS.calls) {
      state.over = `more than ${LIMITS.calls} seo calls`;
      throw new SeoError('query_limit', `${state.over}: fetch wider ranges and aggregate in code.`);
    }
    const run = Object.hasOwn(methods, method) ? methods[method] : undefined;
    if (!run)
      throw new SeoError(
        'invalid_input',
        `seo.${method} does not exist. Methods: ${Object.keys(methods).join(', ')}.`,
      );
    try {
      const result = await run(args ?? {});
      state.rows += Array.isArray(result) ? result.length : 0;
      if (state.rows > LIMITS.runRows) {
        state.over = `more than ${LIMITS.runRows} rows read in one run`;
        throw new SeoError('query_limit', `${state.over}: narrow the periods or aggregate sooner.`);
      }
      return result;
    } catch (err) {
      if (err instanceof SeoError) throw new Error(`${err.code}: ${err.message}`);
      if (err instanceof z.ZodError)
        throw new Error(
          `invalid_input: seo.${method}: ${err.issues.map((i) => `${i.path.join('.') || 'args'} ${i.message}`).join('; ')}`,
        );
      console.error(`run_query: seo.${method} failed`, err);
      throw new Error('internal error: the read failed, try again later');
    }
  };

  // Failures travel as values: a rejected promise across the RPC boundary is reported as uncaught on the host.
  const call = (method: string, args: unknown) =>
    invokeMethod(method, args).then(
      (value) => ({ value }),
      (err: unknown) => ({ error: String(err instanceof Error ? err.message : err) }),
    );

  const close = () => {
    state.closed = true;
  };

  return { call, close, state, methods: Object.keys(methods) };
}

// The agent's code starts on line 2 of main.js, so a reported line is the file line minus one.
const CODE_LINE_OFFSET = 1;

export function wrapCode(code: string, methods: string[]): string {
  const seo = methods
    .map(
      (m) =>
        `${m}:async(a)=>{const r=await host.call(${JSON.stringify(m)},a);if('error' in r)throw new Error(r.error);return r.value}`,
    )
    .join(',');
  return `const text = (e) => { try { return String((e && e.message) || e); } catch { return 'non-Error thrown'; } }; const trace = (e) => { try { return String((e && e.stack) || ''); } catch { return ''; } }; export default { async run(host) { const seo = {${seo}}; let value; try { value = await (async () => {
${code}
})(); } catch (e) { return { ok: false, message: text(e), stack: trace(e) }; }
try { const json = JSON.stringify(value === undefined ? null : value); if (typeof json !== 'string') throw new Error('a function or symbol cannot be serialized'); return { ok: true, json }; } catch (e) { return { ok: false, serialize: true, message: text(e) }; } } };`;
}

const lineOf = (text: string) => {
  const m = /main\.js:(\d+)/.exec(text);
  return m ? Math.max(1, Number(m[1]) - CODE_LINE_OFFSET) : null;
};

const clip = (s: string) => (s.length > 400 ? `${s.slice(0, 400)}…` : s);
const SYNTAX = /SyntaxError|Failed to start Worker|Unexpected|Invalid or unexpected/;

class Timeout extends Error {}

const timeoutAfter = (ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout()), ms);
  });
  return { expired, clear: () => clearTimeout(timer) };
};

export const queryInput = z.object({
  code: z.string().min(1).max(20_000),
  max_tokens: z.int().min(100).max(LIMITS.tokens).optional(),
});

const rowsOf = (v: unknown) => (Array.isArray(v) ? v.length : v === null ? 0 : 1);

type Failure = { code: ErrorCode; message: string };
type Host = ReturnType<typeof createSeoHost>;

const sandboxFailure = (err: unknown, host: Host): Failure => {
  const { over, denied } = host.state;
  if (over) return { code: 'query_limit', message: over };
  if (denied) return { code: denied.code, message: denied.message };
  if (err instanceof Timeout)
    return {
      code: 'query_timeout',
      message: `The code ran longer than ${LIMITS.wallMs / 1000} s.`,
    };
  const text = String(err instanceof Error ? err.message : err);
  if (/cpu/i.test(text))
    return { code: 'query_timeout', message: `The code used more than ${LIMITS.cpuMs} ms of CPU.` };
  if (/hung and would never generate a response/.test(text))
    return { code: 'query_timeout', message: 'The code waits for something that never happens.' };
  const line = lineOf(text);
  return {
    code: 'query_error',
    message: `${SYNTAX.test(text) ? 'Syntax error' : 'Error'}${line ? ` at line ${line}` : ''}: ${clip(text.replace(/^.*?Failed to start Worker:?\s*/s, ''))}`,
  };
};

type Outcome = {
  ok?: unknown;
  json?: unknown;
  message?: unknown;
  stack?: unknown;
  serialize?: unknown;
} | null;

const outcomeFailure = (out: Outcome, host: Host): Failure | undefined => {
  if (out?.ok === false && out.serialize === true)
    return { code: 'query_error', message: `The result is not JSON: ${clip(String(out.message))}` };
  if (out?.ok === false) {
    const { denied } = host.state;
    if (denied) return { code: denied.code, message: denied.message };
    const message = String(out.message);
    const line = lineOf(String(out.stack)) ?? lineOf(message);
    return {
      code: 'query_error',
      message: `Exception${line ? ` at line ${line}` : ''}: ${clip(message)}`,
    };
  }
  if (typeof out?.json !== 'string')
    return { code: 'query_error', message: 'The result is not JSON.' };
};

const parseResult = (json: string, maxTokens: number): { data: unknown } | Failure => {
  const tokens = Math.ceil(json.length / 4);
  if (tokens > maxTokens)
    return {
      code: 'query_limit',
      message: `The result is about ${tokens} tokens, the limit is ${maxTokens}. Aggregate in code and return less.`,
    };
  try {
    return { data: JSON.parse(json) };
  } catch {
    return { code: 'query_error', message: 'The result is not JSON.' };
  }
};

export async function runQuery(
  args: z.infer<typeof queryInput>,
  site: string | undefined,
  ctx: ToolCtx,
  scope: Scope,
) {
  if (!ctx.sandbox)
    return fail('not_configured', 'run_query needs the Worker Loader binding (LOADER).');
  const started = Date.now();
  const host = createSeoHost(ctx, { ...scope, sites: await scope.sites() }, site);
  const failed = ({ code, message }: Failure) => {
    const res = fail(code, message);
    return site ? { ...res, site } : res;
  };

  const wall = timeoutAfter(LIMITS.wallMs);
  let outcome: unknown;
  try {
    outcome = await Promise.race([
      ctx.sandbox({
        source: wrapCode(args.code, host.methods),
        call: host.call,
        cpuMs: LIMITS.cpuMs,
      }),
      wall.expired,
    ]);
  } catch (err) {
    return failed(sandboxFailure(err, host));
  } finally {
    wall.clear();
    host.close();
  }

  if (host.state.over) return failed({ code: 'query_limit', message: host.state.over });
  const out = outcome as Outcome;
  const bad = outcomeFailure(out, host);
  if (bad) return failed(bad);

  const parsed = parseResult(String(out?.json), args.max_tokens ?? LIMITS.tokens);
  if ('code' in parsed) return failed(parsed);
  const { data } = parsed;
  return respond({
    summary: `${rowsOf(data)} rows, ${host.state.calls} calls, ${Date.now() - started} ms`,
    data,
    data_status: host.state.status,
    ...(site ? { site } : {}),
  });
}

export const queryCode = (args: unknown) => {
  const parsed = queryInput.safeParse(args);
  return parsed.success ? parsed.data.code : undefined;
};
