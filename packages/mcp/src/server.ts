import { McpServer } from '@modelcontextprotocol/server';
import type { Site } from '@seoagentmcp/contracts';
import * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { evidenceRecord } from './evidence.ts';
import { registerExtras } from './extras.ts';
import { fail, wire } from './respond.ts';
import { queryCode } from './run-query.ts';
import type { Scope, Tool, ToolCtx } from './tool-kit.ts';
import { tools } from './tools.ts';

/** Runs one tool for the key and writes the call to tool_calls; null for an unknown tool. */
export async function invoke(name: string, args: unknown, ctx: ToolCtx) {
  const t = tools.find((x) => x.name === name);
  return t ? run(t, args, ctx) : null;
}

async function run(t: Tool, args: unknown, ctx: ToolCtx) {
  const started = Date.now();
  const all = await q.siteDomains(ctx.t);
  const allowed = new Set(ctx.key.sites ? all.filter((d) => ctx.key.sites?.includes(d)) : all);
  let sites: Promise<Site[]> | undefined;
  const scope: Scope = {
    allowed,
    all,
    sites: () => {
      sites ??= q.listSites(ctx.t).then((list) => list.filter((s) => allowed.has(s.domain)));
      return sites;
    },
  };
  const res =
    t.write && !q.canWrite(ctx.key.scopes)
      ? fail('scope_missing', `${t.name} changes data; connect the agent with write access.`)
      : await t.run(args, ctx, scope);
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
  await Promise.all([
    q.saveEvidence(
      ctx.t,
      res.evidence.flatMap((ref) => evidenceRecord(ref) ?? []),
    ),
    q.logToolCall(ctx.t, call),
  ]);
  return res;
}

/** The zod schema minus its `$schema` line, which every client receives per tool and none reads. */
export const toolJsonSchema = (input: Tool['input']) => {
  const { $schema: _, ...rest } = z.toJSONSchema(input, { io: 'input' });
  return rest;
};

const wireSchema = (input: Tool['input']) => ({
  '~standard': {
    ...input['~standard'],
    jsonSchema: { input: () => toolJsonSchema(input), output: () => toolJsonSchema(input) },
  },
});

export function buildServer(ctx: ToolCtx) {
  const server = new McpServer({ name: 'seoagentmcp', version: ctx.version });
  for (const t of tools)
    server.registerTool(
      t.name,
      {
        description: t.description,
        inputSchema: wireSchema(t.input),
        annotations: { readOnlyHint: !t.write },
      },
      async (args: unknown) => {
        const res = await run(t, args, ctx);
        return {
          content: [{ type: 'text', text: JSON.stringify(wire(res)) }],
          isError: Boolean(res.error),
        };
      },
    );
  registerExtras(server, (name, args) => invoke(name, args, ctx));
  return server;
}
