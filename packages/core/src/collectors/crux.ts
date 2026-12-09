import { SourceError } from './gsc.ts';

const API = 'https://chromeuxreport.googleapis.com/v1/records:queryRecord';

export const FORM_FACTORS = ['phone', 'desktop'] as const;
export type FormFactor = (typeof FORM_FACTORS)[number];
export type Vital = { p75: number; good: number; needsImprovement: number; poor: number };
export type CruxRecord = {
  periodTo: string | null;
  lcp: Vital | null;
  inp: Vital | null;
  cls: Vital | null;
};
export type CruxTarget = { url: string } | { origin: string };
export type CruxClient = ReturnType<typeof cruxClient>;

type RawMetric = {
  histogram?: { density?: number | string }[];
  percentiles?: { p75?: number | string };
};
type RawRecord = {
  record?: {
    metrics?: Record<string, RawMetric | undefined>;
    collectionPeriod?: { lastDate?: { year: number; month: number; day: number } };
  };
};

/** Good / poor boundaries of each Core Web Vital at the 75th percentile (web.dev). */
const THRESHOLDS = { lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25] } as const;

export const vitalRating = (metric: keyof typeof THRESHOLDS, p75: number) => {
  const [good, poor] = THRESHOLDS[metric];
  return p75 <= good ? 'good' : p75 <= poor ? 'needs_improvement' : 'poor';
};

export function cruxKey(env: Record<string, unknown>): string {
  const key = env.CRUX_API_KEY;
  if (typeof key === 'string' && key) return key;
  throw new SourceError(
    'CrUX is not configured: add a Chrome UX Report API key in Settings → Connections',
    401,
    false,
  );
}

const vital = (m: RawMetric | undefined): Vital | null => {
  const p75 = Number(m?.percentiles?.p75);
  const [good, ni, poor] = (m?.histogram ?? []).map((b) => Number(b.density));
  if (!Number.isFinite(p75) || good === undefined || ni === undefined || poor === undefined)
    return null;
  return { p75, good, needsImprovement: ni, poor };
};

export function parseCruxRecord(body: RawRecord): CruxRecord | null {
  const m = body.record?.metrics;
  if (!m) return null;
  const lcp = vital(m.largest_contentful_paint);
  const inp = vital(m.interaction_to_next_paint);
  const cls = vital(m.cumulative_layout_shift);
  if (!lcp && !inp && !cls) return null;
  const d = body.record?.collectionPeriod?.lastDate;
  const periodTo = d
    ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
    : null;
  return { periodTo, lcp, inp, cls };
}

export function cruxClient(apiKey: string, fetcher: typeof fetch = fetch) {
  async function record(target: CruxTarget, formFactor: FormFactor): Promise<CruxRecord | null> {
    const res = await fetcher(`${API}?${new URLSearchParams({ key: apiKey })}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...target, formFactor: formFactor.toUpperCase() }),
    }).catch((err: unknown) => {
      throw new SourceError(`CrUX network: ${String(err)}`, 0, true);
    });
    if (res.ok) return parseCruxRecord((await res.json()) as RawRecord);
    if (res.status === 404) return null;
    const text = (await res.text()).slice(0, 300);
    if (res.status === 400 && /API_KEY_INVALID|API key not valid/i.test(text))
      throw new SourceError(`CrUX rejected the API key: ${text}`, 401, false);
    const retryable = res.status === 429 || res.status >= 500;
    throw new SourceError(
      `CrUX ${res.status}: ${text}`,
      res.status,
      retryable,
      Number(res.headers.get('retry-after')) || (retryable ? 60 : undefined),
    );
  }

  return {
    record,

    /** A URL without data for the exact form is tried once more with the trailing slash. */
    async page(origin: string, path: string, formFactor: FormFactor) {
      const url = `${origin}${path}`;
      const found = await record({ url }, formFactor);
      return found || path === '/' ? found : record({ url: `${url}/` }, formFactor);
    },

    async check() {
      await record({ origin: 'https://web.dev' }, 'phone');
    },
  };
}
