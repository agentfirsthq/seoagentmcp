import type { ToolCall } from '@seoagentmcp/contracts';
import { createServerFn } from '@tanstack/react-start';
import { api } from './api.server.ts';

export const createKey = createServerFn({ method: 'POST' })
  .validator((d: { name: string; sites: string[] | null; write?: boolean }) => d)
  .handler(async ({ data }) => {
    const res = await api('/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    return (await res.json()) as { id: string; key: string };
  });

export const revokeKey = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    await api(`/keys/${encodeURIComponent(data)}`, { method: 'DELETE' });
  });

/** The first tool call by the key (or, for OAuth clients with no key yet, by anyone) since `since`. */
export const firstCall = createServerFn({ method: 'GET' })
  .validator((d: { client: string | null; since: string }) => d)
  .handler(async ({ data }) => {
    const res = await api(
      data.client ? `/tool-calls?client=${encodeURIComponent(data.client)}` : '/tool-calls',
    );
    const calls = (await res.json()) as ToolCall[];
    return calls.filter((c) => c.at >= data.since).at(-1) ?? null;
  });
