import { type AgentClient, type Budget, ErrorCode, type ToolCall } from '@seoagentmcp/contracts';
import { now, schema } from '@seoagentmcp/db';
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { addDays } from '../dates.ts';
import { readTuning } from './settings.ts';
import type { Tenant } from './tenant.ts';

/** Agents with write access may log changes and ship tasks. */
export const canWrite = (scopes: string[]) => scopes.includes('write') || scopes.includes('tasks');

export type ApiKey = { id: string; name: string; sites: string[] | null; scopes: string[] };

const TOOL_CALLS_KEPT = 500;
const SPEND_DAYS = 30;

export async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createApiKey(
  t: Tenant,
  opts: { name: string; sites: string[] | null; scopes: string[] },
): Promise<{ id: string; key: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const key = `sk_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  const [row] = await t.db
    .insert(schema.apiKeys)
    .values({ ...opts, keyHash: await hashKey(key), start: key.slice(0, 7) })
    .returning({ id: schema.apiKeys.id });
  return { id: row?.id ?? '', key };
}

export async function findApiKey(t: Tenant, key: string): Promise<ApiKey | null> {
  const k = schema.apiKeys;
  const [row] = await t.db
    .update(k)
    .set({ lastUsedAt: now })
    .where(and(eq(k.keyHash, await hashKey(key)), isNull(k.revokedAt)))
    .returning({ id: k.id, name: k.name, sites: k.sites, scopes: k.scopes });
  return row ?? null;
}

export type ToolCallLog = {
  clientId: string;
  tool: string;
  site: string | null;
  summary: string;
  tokens: number;
  ms: number;
  error: string | null;
  costUsd?: number;
  code?: string | undefined;
};

export async function logToolCall(t: Tenant, call: ToolCallLog): Promise<void> {
  await t.db.insert(schema.toolCalls).values(call);
  // Paid calls stay for the 30-day spend chart even past the newest 500.
  const cutoff = addDays(new Date().toISOString().slice(0, 10), -SPEND_DAYS);
  await t.db.run(sql`delete from tool_calls where id not in
    (select id from tool_calls order by at desc limit ${TOOL_CALLS_KEPT})
    and (cost_usd = 0 or at < ${cutoff})`);
}

/** Saves one agent bug or wish; returns the row id the app shows the owner. */
export async function saveFeedback(
  t: Tenant,
  f: { clientId: string; message: string; tool?: string | undefined; callId?: string | undefined },
): Promise<string> {
  const [row] = await t.db.insert(schema.feedback).values(f).returning({ id: schema.feedback.id });
  return row?.id ?? '';
}

const KINDS = ['claude', 'cursor', 'codex', 'chatgpt'] as const;
const kindOf = (name: string): AgentClient['kind'] =>
  KINDS.find((k) => name.toLowerCase().includes(k)) ?? 'other';

const lastCall = (table: string) =>
  sql<string | null>`(select max(at) from tool_calls where client_id = ${sql.raw(table)}.id)`;

/** API keys and OAuth clients the owner approved, newest first. */
export async function listAgents(t: Tenant): Promise<AgentClient[]> {
  const k = schema.apiKeys;
  const o = schema.oauthClients;
  const [keys, clients] = await Promise.all([
    t.db
      .select({
        id: k.id,
        name: k.name,
        sites: k.sites,
        scopes: k.scopes,
        createdAt: k.createdAt,
        revokedAt: k.revokedAt,
        lastCall: lastCall('api_keys'),
      })
      .from(k),
    t.db
      .select({
        id: o.id,
        name: o.name,
        sites: o.sites,
        scopes: o.scopes,
        createdAt: o.approvedAt,
        revokedAt: o.revokedAt,
        lastCall: lastCall('oauth_clients'),
      })
      .from(o)
      .where(isNotNull(o.approvedAt)),
  ]);
  return [...keys, ...clients]
    .map((r) => ({
      id: r.id,
      name: r.name,
      kind: kindOf(r.name),
      sites: r.sites ?? [],
      rights: {
        read: true,
        tasks: canWrite(r.scopes),
        build: r.scopes.includes('build'),
      },
      status: r.revokedAt ? ('revoked' as const) : ('active' as const),
      last_call_at: r.lastCall,
      connected_at: r.createdAt ?? '',
    }))
    .sort((a, b) => b.connected_at.localeCompare(a.connected_at));
}

export async function listToolCalls(
  t: Tenant,
  opts: { client?: string | undefined } = {},
): Promise<ToolCall[]> {
  const c = schema.toolCalls;
  const rows = await t.db
    .select()
    .from(c)
    .where(opts.client ? eq(c.clientId, opts.client) : undefined)
    .orderBy(desc(c.at))
    .limit(100);
  return rows.map((r) => ({
    id: r.id,
    client_id: r.clientId,
    tool: r.tool,
    site: r.site,
    summary: r.summary,
    tokens: r.tokens,
    cost_usd: r.costUsd,
    error: ErrorCode.safeParse(r.error).data ?? null,
    code: r.code,
    at: r.at,
  }));
}

export async function revokeApiKey(t: Tenant, id: string): Promise<boolean> {
  const k = schema.apiKeys;
  const rows = await t.db
    .update(k)
    .set({ revokedAt: now })
    .where(and(eq(k.id, id), isNull(k.revokedAt)))
    .returning({ id: k.id });
  return rows.length > 0;
}

/** Paid spend per UTC day for the 30 days ending `today`, zero-filled. */
export async function getBudget(t: Tenant, today: string): Promise<Budget> {
  const from = addDays(today, 1 - SPEND_DAYS);
  const c = schema.toolCalls;
  const day = sql<string>`substr(${c.at}, 1, 10)`;
  const rows = await t.db
    .select({ date: day, usd: sql<number>`sum(${c.costUsd})` })
    .from(c)
    .where(sql`${day} >= ${from}`)
    .groupBy(day);
  const spent = new Map(rows.map((r) => [r.date, r.usd]));
  const spend_30d = Array.from({ length: SPEND_DAYS }, (_, i) => {
    const date = addDays(from, i);
    return { date, usd: spent.get(date) ?? 0 };
  });
  const { budget } = await readTuning(t);
  return {
    per_call_limit_usd: budget.per_call_usd,
    per_day_limit_usd: budget.per_day_usd,
    spent_today_usd: spent.get(today) ?? 0,
    spend_30d,
  };
}
