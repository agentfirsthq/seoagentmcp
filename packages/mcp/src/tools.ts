import * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { aiTools } from './ai-tools.ts';
import { growthTools } from './growth-tools.ts';
import { GUIDE } from './guide.ts';
import { marketTools } from './market-tools.ts';
import { readTools } from './read-tools.ts';
import { fail, respond } from './respond.ts';
import { API_TYPES } from './run-query.ts';
import { setupTools } from './setup-tools.ts';
import { noSite, siteTool, type Tool, tool } from './tool-kit.ts';
import { workTools } from './work-tools.ts';

const TOPICS = [...GUIDE, { topic: 'run_query', title: 'run_query API', text: API_TYPES }];

const productTools: Tool[] = [
  tool({
    name: 'read_product_guide',
    description:
      'How this product works, from its own guide: what it is, setup, call order, rules, what not to do. Call without topic for the list.',
    input: z.object({ topic: z.string().max(40).optional() }),
    run: async ({ topic }) => {
      if (topic === undefined)
        return respond({
          summary: `Guide topics: ${TOPICS.map((t) => t.topic).join(', ')}.`,
          data: { topics: TOPICS.map(({ topic, title }) => ({ topic, title })) },
        });
      const found = TOPICS.find((t) => t.topic === topic);
      if (!found)
        return fail(
          'not_found',
          `No guide topic "${topic}".`,
          TOPICS.map((t) => t.topic),
        );
      const { title, text } = found;
      return respond({ summary: title, data: { topic, title, text } });
    },
  }),
  tool({
    name: 'send_feedback',
    description: 'Send a bug or a wish from your client; the owner reads it in the app.',
    input: z.object({
      message: z.string().trim().min(5).max(2000),
      tool: z.string().max(60).optional(),
      call_id: z.string().max(60).optional(),
    }),
    run: async (args, ctx) => {
      const id = await q.saveFeedback(ctx.t, {
        clientId: ctx.key.name,
        message: args.message,
        tool: args.tool,
        callId: args.call_id,
      });
      return respond({ summary: 'Thanks, feedback saved.', data: { id } });
    },
  }),
  siteTool({
    name: 'pause_site',
    description: 'Pause collection for one site, or resume it; paused sites keep their data.',
    input: z.object({ paused: z.boolean() }),
    write: true,
    run: async ({ paused }, ctx, domain) => {
      const row = await q.setSiteStatus(ctx.t, domain, paused ? 'paused' : 'active');
      if (!row) return noSite(domain);
      return respond({
        site: domain,
        summary: paused
          ? `Collection paused for ${domain}; data is kept.`
          : `Collection resumed for ${domain}.`,
        data: row,
      });
    },
  }),
];

export const tools: Tool[] = [
  ...setupTools,
  ...readTools,
  ...workTools,
  ...marketTools,
  ...aiTools,
  ...growthTools,
  ...productTools,
];
