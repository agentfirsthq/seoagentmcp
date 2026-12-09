import {
  MetricSeries,
  PageRow,
  QueryRow,
  Share,
  SharedChange,
  SharedDashboard,
  SharedSite,
  SharedTask,
  SharedVerdict,
  Summary,
} from '@seoagentmcp/contracts';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { api } from './api.server.ts';

export const listShares = createServerFn({ method: 'GET' })
  .validator((dashboard: string) => dashboard)
  .handler(async ({ data }) =>
    z
      .array(Share)
      .parse(await (await api(`/dashboards/${encodeURIComponent(data)}/shares`)).json()),
  );

export const createShare = createServerFn({ method: 'POST' })
  .validator((d: { dashboard: string; days: 7 | 30 | 90 | null }) => d)
  .handler(async ({ data }) => {
    const res = await api(`/dashboards/${encodeURIComponent(data.dashboard)}/shares`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ days: data.days }),
    });
    return (await res.json()) as { id: string; token: string; expires_at: string | null };
  });

export const revokeShare = createServerFn({ method: 'POST' })
  .validator((d: { dashboard: string; id: string }) => d)
  .handler(async ({ data }) => {
    await api(
      `/dashboards/${encodeURIComponent(data.dashboard)}/shares/${encodeURIComponent(data.id)}`,
      { method: 'DELETE' },
    );
  });

/** The shared dashboard with its data, or null for an unknown, revoked or expired link. */
export const loadShared = createServerFn({ method: 'GET' })
  .validator((token: string) => token)
  .handler(async ({ data: token }) => {
    const { env } = await import('cloudflare:workers');
    if (env.DATA_SOURCE !== 'db') return null;
    const { forward } = await import('./api.server.ts');
    const at = (path: string) => forward(`/share/${encodeURIComponent(token)}${path}`);
    const get = async <T extends z.ZodType>(schema: T, path: string) => {
      const res = await at(path);
      if (!res.ok) throw new Error(`GET /api/share: ${res.status}`);
      return schema.parse(await res.json()) as z.infer<T>;
    };
    const res = await at('');
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GET /api/share: ${res.status}`);
    const dash = SharedDashboard.parse(await res.json());
    const { dashboardData } = await import('~/components/widgets');
    const list =
      <T extends z.ZodType>(schema: T, name: string) =>
      () =>
        get(z.array(schema), `/${name}`);
    const data = await dashboardData(
      {
        listSites: list(SharedSite, 'sites'),
        listSummaries: list(Summary, 'summaries'),
        listPages: list(PageRow, 'pages'),
        listQueries: list(QueryRow, 'queries'),
        listChanges: list(SharedChange, 'changes'),
        listVerdicts: list(SharedVerdict, 'verdicts'),
        listTasks: list(SharedTask, 'tasks'),
        getSeries: (domain, metric) =>
          get(MetricSeries, `/sites/${encodeURIComponent(domain)}/series/${metric}`),
      },
      dash,
    );
    return { ...data, shared: true as const };
  });
