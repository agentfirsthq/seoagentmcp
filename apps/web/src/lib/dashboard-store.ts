import type { Dashboard } from '@seoagentmcp/contracts';
import { createServerFn } from '@tanstack/react-start';
import { api } from './api.server.ts';

export const saveDashboard = createServerFn({ method: 'POST' })
  .validator((d: Dashboard) => d)
  .handler(async ({ data }) => {
    await api(`/dashboards/${encodeURIComponent(data.id)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
  });

export const deleteDashboard = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    await api(`/dashboards/${encodeURIComponent(data)}`, { method: 'DELETE' });
  });
