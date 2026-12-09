import { createServerFn } from '@tanstack/react-start';

export type NotificationSettings = {
  email: { to: string | null; on: boolean; tz: string } | null;
  telegram: { bot: boolean; connected: boolean };
  resend: boolean;
};

const call = async (path: string, init?: RequestInit) => {
  const { api } = await import('./api.server.ts');
  return api(`/notifications${path}`, init);
};
const json = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

/** Null in the fixtures mode, which has no owner to notify. */
export const getNotifications = createServerFn({ method: 'GET' }).handler(async () => {
  const { env } = await import('cloudflare:workers');
  if (env.DATA_SOURCE !== 'db') return null;
  return (await (await call('')).json()) as NotificationSettings;
});

export const setEmail = createServerFn({ method: 'POST' })
  .validator((d: { to?: string; on?: boolean; tz?: string }) => d)
  .handler(async ({ data }) => {
    const res = await call('/email', { method: 'PATCH', ...json(data) });
    if (!res.ok)
      throw new Error(
        res.status === 400 ? 'Enter a valid email address.' : `Could not save (${res.status})`,
      );
  });

export const sendTestDigest = createServerFn({ method: 'POST' }).handler(
  async () =>
    (await (await call('/digest', { method: 'POST' })).json()) as { to: string; subject: string },
);

export const linkTelegram = createServerFn({ method: 'POST' }).handler(
  async () => (await (await call('/telegram', { method: 'POST' })).json()) as { link: string },
);

export const checkTelegram = createServerFn({ method: 'POST' }).handler(
  async () =>
    (await (await call('/telegram/check', { method: 'POST' })).json()) as { connected: boolean },
);

export const unlinkTelegram = createServerFn({ method: 'POST' }).handler(async () => {
  await call('/telegram', { method: 'DELETE' });
});
