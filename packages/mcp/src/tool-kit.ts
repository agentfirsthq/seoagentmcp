import type { Site, ToolResponse } from '@seoagentmcp/contracts';
import type { Market } from '@seoagentmcp/core';
import type * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { fail } from './respond.ts';
import type { Sandbox } from './run-query.ts';
import type { SetupCtx } from './setup.ts';
import { resolveSite } from './site.ts';

/** `verdict` schedules the verdict of a new change; without it the change waits for a manual check. */
export type ToolCtx = {
  t: q.Tenant;
  key: q.ApiKey;
  version: string;
  verdict?: (changeId: string) => Promise<unknown>;
  market?: Market;
  setup?: SetupCtx;
  loginLink?: () => Promise<{ url: string; expires_at: string }>;
  track?: (call: q.ToolCallLog) => void;
  sandbox?: Sandbox;
};
/** Domains the key reads, plus every domain to tell `forbidden_site` from `site_not_found`; `sites` loads the full rows once. */
export type Scope = { allowed: Set<string>; all: string[]; sites: () => Promise<Site[]> };
type Run<A> = (args: A, ctx: ToolCtx, scope: Scope) => Promise<ToolResponse<unknown>>;
export type Tool = {
  name: string;
  description: string;
  input: z.ZodObject;
  write?: boolean;
  run: Run<unknown>;
};

export const tool = <I extends z.ZodObject>(def: {
  name: string;
  description: string;
  input: I;
  write?: boolean;
  run: Run<z.infer<I>>;
}): Tool => ({ ...def, run: (raw, ctx, scope) => def.run(def.input.parse(raw ?? {}), ctx, scope) });

export const siteArg = z.string().optional();

export const today = () => new Date().toISOString().slice(0, 10);

export const noSite = (domain: string) => fail('site_not_found', `No site ${domain}.`);

export const chooseSite = (
  requested: string | undefined,
  scope: Scope,
): string | ToolResponse<unknown> => {
  const choice = resolveSite(requested, [...scope.allowed], scope.all);
  return 'error' in choice
    ? fail(choice.error.code, choice.error.message, choice.error.candidates)
    : choice.site;
};

export const optionalSite = (requested: string | undefined, scope: Scope) =>
  requested ? chooseSite(requested, scope) : undefined;

/** A tool on one site: resolves `site` first and answers with the resolution error. */
export const siteTool = <I extends z.ZodObject>(def: {
  name: string;
  description: string;
  input: I;
  write?: boolean;
  run: (args: z.infer<I>, ctx: ToolCtx, domain: string) => Promise<ToolResponse<unknown>>;
}): Tool => {
  const input = def.input.extend({ site: siteArg });
  return {
    ...def,
    input,
    run: async (raw, ctx, scope) => {
      const args = def.input.parse(raw ?? {});
      const site = chooseSite(siteArg.parse((raw as { site?: unknown } | undefined)?.site), scope);
      return typeof site === 'object' ? site : def.run(args, ctx, site);
    },
  };
};
