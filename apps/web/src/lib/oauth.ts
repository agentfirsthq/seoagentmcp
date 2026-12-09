import { createServerFn } from '@tanstack/react-start';
import { api } from './api.server.ts';

export type Consent = { client: { id: string; name: string } | null; sites: string[] };
export type Approval = {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: 'S256';
  access: 'read' | 'write';
  sites: string[] | null;
  state?: string | undefined;
};

/** The client asking for access, or null when its id or redirect_uri does not match a registration. */
export const getConsent = createServerFn({ method: 'GET' })
  .validator((d: { client_id: string; redirect_uri: string }) => d)
  .handler(async ({ data }): Promise<Consent> => {
    const sites = ((await (await api('/sites')).json()) as { domain: string }[]).map(
      (s) => s.domain,
    );
    const res = await api(`/oauth/clients/${encodeURIComponent(data.client_id)}`).catch(() => null);
    const client = res
      ? ((await res.json()) as { id: string; name: string; redirect_uris: string[] })
      : null;
    return {
      client: client?.redirect_uris.includes(data.redirect_uri) ? client : null,
      sites,
    };
  });

export const approve = createServerFn({ method: 'POST' })
  .validator((d: Approval) => d)
  .handler(async ({ data }) => {
    const res = await api('/oauth/approve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    return ((await res.json()) as { redirect: string }).redirect;
  });
