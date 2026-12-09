import { createServerFn } from '@tanstack/react-start';
import { api } from './api.server.ts';

export const setPaused = createServerFn({ method: 'POST' })
  .validator((d: { domain: string; paused: boolean }) => d)
  .handler(async ({ data }) => {
    await api(`/sites/${encodeURIComponent(data.domain)}/status`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paused: data.paused }),
    });
  });
