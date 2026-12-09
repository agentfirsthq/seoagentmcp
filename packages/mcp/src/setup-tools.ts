import type { ToolResponse } from '@seoagentmcp/contracts';
import { SourceError } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { fail, respond } from './respond.ts';
import {
  type LinkSource,
  type SetupCtx,
  SOURCE_IDS,
  type SourceId,
  searchConsoleSteps,
} from './setup.ts';
import { type Tool, type ToolCtx, tool } from './tool-kit.ts';

const LINKED_AS: Partial<Record<SourceId, LinkSource>> = {
  ga4: 'ga4',
  umami: 'umami',
  umami_cloud: 'umami',
  cloudflare: 'cloudflare',
  bing: 'bing',
  crux: 'crux',
};

/** Setup covers the whole install, so a key limited to some sites cannot use it. */
async function withSetup(
  ctx: ToolCtx,
  source: SourceId,
  run: (setup: SetupCtx) => Promise<ToolResponse<unknown>>,
): Promise<ToolResponse<unknown>> {
  if (ctx.key.sites !== null)
    return fail('scope_missing', 'Setup needs access to all sites, not a selection.');
  if (!ctx.setup) return fail('not_configured', 'Setup works on a running install.');
  try {
    return await run(ctx.setup);
  } catch (err) {
    if (!(err instanceof SourceError)) throw err;
    const fix = `If the saved key is wrong, the owner replaces it at ${ctx.setup.origin}/connect/${source}`;
    return fail(
      err.status === 401 ? 'not_configured' : 'source_broken',
      `${err.message.slice(0, 200)}. ${fix}`,
    );
  }
}

export const setupTools: Tool[] = [
  tool({
    name: 'setup_status',
    description:
      'What is connected on this install, the sites with their sources, and the next setup step. Start here on a new install.',
    input: z.object({}),
    run: (_args, ctx) =>
      withSetup(ctx, 'search_console', async (setup) => {
        const connections = await Promise.all(
          SOURCE_IDS.map(async (id) => ({ source: id, connected: await setup.connected(id) })),
        );
        const sources = await q.listSources(ctx.t);
        const sites = (await q.listSites(ctx.t)).map((s) => ({
          site: s.domain,
          sources: sources
            .filter((x) => x.domain === s.domain)
            .map((x) => ({
              kind: x.kind,
              status: x.status,
              ...(x.lastError ? { error: x.lastError } : {}),
              ...(x.meta.backfill ? { history_days: x.meta.backfill } : {}),
            })),
        }));
        const google = connections.some((c) => c.source === 'search_console' && c.connected);
        const next = !google
          ? 'Connect Search Console: connect_source with source search_console.'
          : sites.length === 0
            ? 'Add sites: list_properties, then add_site with the ones the owner picks.'
            : 'Ready. Other sources are optional: connect_source.';
        return respond({
          summary: `${sites.length} site(s). ${next}`,
          data: { connections, sites, next },
        });
      }),
  }),
  tool({
    name: 'list_properties',
    description:
      'Search Console properties the install can read, with 28-day clicks and whether each is added.',
    input: z.object({}),
    run: (_args, ctx) =>
      withSetup(ctx, 'search_console', async (setup) => {
        const list = await setup.properties();
        return respond({
          summary: list.length
            ? `${list.length} propert${list.length === 1 ? 'y' : 'ies'}.`
            : 'No properties yet: the owner has to add the connected Google account as a user in Search Console.',
          data: list,
          data_status: list.length ? 'ok' : 'no_data',
        });
      }),
  }),
  tool({
    name: 'add_site',
    write: true,
    description:
      'Adds sites by their properties from list_properties and starts loading 16 months of history. Add only the ones the owner chose.',
    input: z.object({ properties: z.array(z.string().min(1)).min(1).max(50) }),
    run: ({ properties }, ctx) =>
      withSetup(ctx, 'search_console', async (setup) => {
        const added = await setup.addSites(properties);
        if (!added)
          return fail(
            'not_found',
            'Some properties are not in list_properties; nothing was added.',
          );
        return respond({
          summary: `Added ${added.map((s) => s.domain).join(', ')}. History is loading.`,
          data: { added: added.map((s) => s.domain) },
        });
      }),
  }),
  tool({
    name: 'connect_source',
    write: true,
    description:
      'Connects a source. Without its key it returns a page where the owner enters it (never ask for keys in chat); once the key is saved, call again to link GA4, Umami, Cloudflare, Bing or CrUX to the sites. For search_console it returns gcloud commands to run on the owner’s machine after they agree.',
    input: z.object({ source: z.enum(SOURCE_IDS) }),
    run: ({ source }, ctx) =>
      withSetup(ctx, source, async (setup) => {
        if (!(await setup.connected(source))) {
          if (source === 'search_console') {
            const { token, expiresAt } = await setup.keyUpload();
            return respond({
              summary:
                'Run the commands after the owner agrees; the upload works once, 10 minutes.',
              data: {
                ...searchConsoleSteps(setup.origin, token),
                expires_at: expiresAt.toISOString(),
              },
            });
          }
          return respond({
            summary: 'Give the owner this link, then call connect_source again.',
            data: { url: `${setup.origin}/connect/${source}` },
          });
        }
        const linkAs = LINKED_AS[source];
        if (!linkAs)
          return respond({
            summary:
              source === 'search_console'
                ? 'Already connected. Next: list_properties.'
                : source === 'telegram'
                  ? 'The bot token is saved. The owner connects the chat in Settings → Notifications.'
                  : 'Already connected.',
            data: { connected: true },
          });
        const { sources, unmatched } = await setup.link(linkAs);
        const linked = sources.map((s) => s.domain);
        return respond({
          summary: `Linked ${linked.length} site(s), ${unmatched.length} without a matching site.`,
          data: { linked, unmatched },
        });
      }),
  }),
  tool({
    name: 'login_link',
    write: true,
    description:
      'One-time link that signs the owner in on another browser, valid 10 minutes. Call it only when the owner asks, and show the link to nobody else.',
    input: z.object({}),
    run: async (_args, ctx) => {
      if (ctx.key.sites !== null)
        return fail('scope_missing', 'Login links need access to all sites, not a selection.');
      if (!ctx.loginLink) return fail('not_configured', 'Login links work on a deployed install.');
      return respond({
        summary: 'One-time sign-in link, valid 10 minutes.',
        data: await ctx.loginLink(),
      });
    },
  }),
];
