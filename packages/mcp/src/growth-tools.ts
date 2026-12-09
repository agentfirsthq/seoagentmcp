import { auditFixes, auditPage } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { fail, respond } from './respond.ts';
import { noSite, siteTool, type Tool, tool } from './tool-kit.ts';

const STATUSES = ['proposed', 'submitted', 'live', 'skipped', 'rejected'] as const;

export const growthTools: Tool[] = [
  siteTool({
    name: 'update_backlink',
    write: true,
    description:
      'Add or update a backlink ledger host (read: seo.backlinks). link_url is re-checked weekly.',
    input: z.object({
      host: z.string().trim().min(3).max(200),
      status: z.enum(STATUSES).optional(),
      note: z.string().max(1000).optional(),
      link_url: z.url().optional(),
    }),
    run: async (args, ctx, domain) => {
      const row = await q.saveBacklink(ctx.t, domain, { ...args, linkUrl: args.link_url });
      if (!row) return noSite(domain);
      return respond({ site: domain, summary: `${row.host}: ${row.status}.`, data: row });
    },
  }),
  tool({
    name: 'audit_url',
    description:
      'Audit any public page, no site needed: indexability, crawler blocks, tags, JSON-LD, llms.txt. Top 3 fixes first.',
    input: z.object({ url: z.url() }),
    run: async (args) => {
      const facts = await auditPage(args.url);
      if (!facts.status) return fail('not_found', `Could not fetch ${args.url}.`);
      const fixes = auditFixes(facts);
      return respond({
        summary: fixes.length
          ? `${fixes.length} fix(es); first: ${fixes[0]?.fix}`
          : 'No issues found.',
        data: { facts, top: fixes.slice(0, 3), fixes },
      });
    },
  }),
];
