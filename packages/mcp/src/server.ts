import { McpServer } from '@modelcontextprotocol/server';
import * as q from '@seoagentmcp/core/queries';
import { registerExtras } from './extras.ts';
import { fail } from './respond.ts';
import { queryCode } from './run-query.ts';
import type { Tool, ToolCtx } from './tool-kit.ts';
import { evidenceRecord, tools } from './tools.ts';

/** Runs one tool for the key and writes the call to tool_calls; null for an unknown tool. */
export async function invoke(name: string, args: unknown, ctx: ToolCtx) {
  const t = tools.find((x) => x.name === name);
  return t ? run(t, args, ctx) : null;
}

async function run(t: Tool, args: unknown, ctx: ToolCtx) {
  const started = Date.now();
  const all = await q.listSites(ctx.t);
  const sites = ctx.key.sites ? all.filter((s) => ctx.key.sites?.includes(s.domain)) : all;
  const scope = {
    sites,
    allowed: new Set(sites.map((s) => s.domain)),
    all: all.map((s) => s.domain),
  };
  const res =
    t.write && !q.canWrite(ctx.key.scopes)
      ? fail('scope_missing', `${t.name} changes data; connect the agent with write access.`)
      : await t.run(args, ctx, scope);
  await q.saveEvidence(
    ctx.t,
    res.evidence.flatMap((ref) => evidenceRecord(ref) ?? []),
  );
  const call = {
    clientId: ctx.key.id,
    tool: t.name,
    site: res.site ?? null,
    summary: res.summary,
    tokens: res.tokens,
    ms: Date.now() - started,
    error: res.error?.code ?? null,
    costUsd: res.cost_usd ?? 0,
    ...(t.name === 'run_query' ? { code: queryCode(args) } : {}),
  };
  ctx.track?.(call);
  await q.logToolCall(ctx.t, call);
  return res;
}

export function buildServer(ctx: ToolCtx) {
  const server = new McpServer({ name: 'seoagentmcp', version: ctx.version });
  for (const t of tools)
    server.registerTool(
      t.name,
      { description: t.description, inputSchema: t.input, annotations: { readOnlyHint: !t.write } },
      async (args: unknown) => {
        const res = await run(t, args, ctx);
        return {
          content: [{ type: 'text', text: JSON.stringify(res) }],
          isError: Boolean(res.error),
        };
      },
    );
  registerExtras(server, (name, args) => invoke(name, args, ctx));
  return server;
}
