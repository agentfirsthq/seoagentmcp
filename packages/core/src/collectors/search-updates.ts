import { z } from 'zod';

export type SearchUpdate = {
  id: string;
  service: string;
  title: string;
  startDate: string;
  endDate: string | null;
  impact: string | null;
};

// status.search.google.com/incidents.json is an unversioned array carrying more fields than we
// keep; an entry missing the ones we rely on is skipped, and end is absent while a rollout runs.
const incident = z.object({
  id: z.string(),
  begin: z.string(),
  external_desc: z.string(),
  service_name: z.string(),
  end: z.string().nullish(),
  severity: z.string().nullish(),
});

export function parseIncidents(json: unknown): SearchUpdate[] {
  if (!Array.isArray(json)) return [];
  const out: SearchUpdate[] = [];
  for (const item of json) {
    const parsed = incident.safeParse(item);
    if (!parsed.success) continue;
    out.push({
      id: parsed.data.id,
      service: parsed.data.service_name,
      title: parsed.data.external_desc,
      startDate: parsed.data.begin.slice(0, 10),
      endDate: parsed.data.end ? parsed.data.end.slice(0, 10) : null,
      impact: parsed.data.severity ?? null,
    });
  }
  return out;
}

export async function fetchSearchUpdates(fetcher: typeof fetch = fetch): Promise<SearchUpdate[]> {
  const res = await fetcher('https://status.search.google.com/incidents.json');
  if (!res.ok) throw new Error(`Google Search status feed responded ${res.status}`);
  return parseIncidents(await res.json());
}
