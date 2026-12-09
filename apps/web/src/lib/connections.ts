import { createServerFn } from '@tanstack/react-start';

export type Setting = {
  name: string;
  secret: boolean;
  set: boolean;
  from: 'app' | 'worker' | null;
  value?: string;
};
export type Connections = { redirect_uri: string; settings: Setting[] };

/** Null in the fixtures mode, which has no database to keep settings in. */
export const getConnections = createServerFn({ method: 'GET' }).handler(async () => {
  const { env } = await import('cloudflare:workers');
  if (env.DATA_SOURCE !== 'db') return null;
  const { api } = await import('./api.server.ts');
  return (await (await api('/settings')).json()) as Connections;
});

export const saveConnections = createServerFn({ method: 'POST' })
  .validator((d: Record<string, string | null>) => d)
  .handler(async ({ data }) => {
    const { forward } = await import('./api.server.ts');
    const res = await forward('/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(body?.message ?? `Could not save (${res.status})`);
    }
  });
