import { createServerFn } from '@tanstack/react-start';
import { type Appearance, appearance, applyAppearance } from '~/components/shell/theme';

const call = async (init?: RequestInit) => {
  const { api } = await import('./api.server.ts');
  return api('/appearance', init);
};

const getAppearance = createServerFn({ method: 'GET' }).handler(async () => {
  const { env } = await import('cloudflare:workers');
  if (env.DATA_SOURCE !== 'db') return null;
  return (await (await call()).json()) as Appearance;
});

const putAppearance = createServerFn({ method: 'POST' })
  .validator((a: Appearance) => a)
  .handler(async ({ data }) => {
    const { env } = await import('cloudflare:workers');
    if (env.DATA_SOURCE !== 'db') return;
    await call({
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
  });

const same = (a: Appearance, b: Appearance) =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// note: localStorage is the pre-paint cache, so a browser that has never opened the app paints the
// defaults once before the server copy lands; upgrade path is rendering the owner's look in SSR.
export async function pullAppearance() {
  const saved = await getAppearance().catch(() => null);
  if (saved && !same(saved, appearance())) applyAppearance(saved);
}

export const pushAppearance = () => putAppearance({ data: appearance() }).catch(() => {});
