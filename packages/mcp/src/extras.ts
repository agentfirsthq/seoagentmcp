import { type McpServer, ResourceTemplate } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { API_TYPES } from './run-query.ts';

export type Call = (
  name: string,
  args: unknown,
) => Promise<{ summary: string; data?: unknown; error?: { message: string } | undefined } | null>;

const markdown = (res: Awaited<ReturnType<Call>>) =>
  !res || res.error
    ? `# ${res?.error?.message ?? 'Unknown tool'}\n`
    : `# ${res.summary}\n\n\`\`\`json\n${JSON.stringify(res.data, null, 2)}\n\`\`\`\n`;

export function registerExtras(server: McpServer, call: Call): void {
  const read = (tool: string) => async (uri: URL, variables: Record<string, string | string[]>) => {
    const domain = Array.isArray(variables.domain) ? variables.domain[0] : variables.domain;
    const res = await call(tool, { site: domain });
    return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: markdown(res) }] };
  };
  // list stays undefined on purpose: any domain fits the template, so there is no fixed set to enumerate
  server.registerResource(
    'site-summary',
    new ResourceTemplate('site://{domain}/summary.md', { list: undefined }),
    {
      title: 'Site summary',
      description:
        'Clicks, impressions, CTR and position for the last 28 days against the previous 28.',
      mimeType: 'text/markdown',
    },
    read('get_summary'),
  );
  server.registerResource(
    'site-alerts',
    new ResourceTemplate('site://{domain}/alerts.md', { list: undefined }),
    {
      title: 'Site alerts',
      description: 'Significant drops and spikes for the site.',
      mimeType: 'text/markdown',
    },
    read('list_alerts'),
  );
  server.registerResource(
    'run-query-api',
    'seoagentmcp://run-query/api.d.ts',
    {
      title: 'run_query API',
      description: 'TypeScript types of the read-only `seo` object that run_query code receives.',
      mimeType: 'text/plain',
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/plain', text: API_TYPES }] }),
  );
  server.registerPrompt(
    'weekly-review',
    {
      title: 'Weekly review',
      description: 'What moved this week, why, and the one task to ship.',
      argsSchema: z.object({ site: z.string() }),
    },
    ({ site }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Weekly review of ${site}: call get_summary, then list_alerts, then list_opportunities. Report the week in three lines: what moved, why (quote alert causes), and the top task with its expected clicks a week. Then update_task the top task and ship it, or say what blocks you.`,
          },
        },
      ],
    }),
  );
  server.registerPrompt(
    'diagnose-drop',
    {
      title: 'Diagnose a traffic drop',
      description: 'Trace a drop to its causes and end with one fix to ship.',
      argsSchema: z.object({ site: z.string(), url: z.string().optional() }),
    },
    ({ site, url }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Traffic dropped on ${url ?? site}: call list_alerts, then explain_change for that page or the site, then list_changes for the same dates. Quote the causes with their confidence, not your own theory. End with one fix and log_change once it ships.`,
          },
        },
      ],
    }),
  );
}
