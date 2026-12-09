import { z } from 'zod';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const budget = {
  per_call_usd: z.number().positive().max(100),
  per_day_usd: z.number().positive().max(1000),
};
const market = {
  location_code: z.int().min(1).max(99_999_999),
  language_code: z.string().regex(/^[a-z]{2,3}(-[a-z]{2,4})?$/i),
};
const alerts = {
  drop_z: z.number().min(-6).max(-1),
  min_daily_clicks: z.number().min(0).max(100_000),
  page_min_clicks: z.int().min(0).max(1_000_000),
  pages_watched: z.int().min(0).max(500),
};
const tasks = {
  per_site: z.int().min(0).max(50),
  missing_pages: z.int().min(0).max(20),
  cannibals: z.int().min(0).max(20),
  title_mismatches: z.int().min(0).max(20),
};
const digest = {
  day: z.enum(WEEKDAYS),
  hour: z.int().min(0).max(23),
};

export const TUNING_DEFAULTS = {
  budget: { per_call_usd: 0.25, per_day_usd: 2 },
  market: { location_code: 2840, language_code: 'en' },
  alerts: { drop_z: -2, min_daily_clicks: 5, page_min_clicks: 140, pages_watched: 50 },
  tasks: { per_site: 5, missing_pages: 3, cannibals: 3, title_mismatches: 3 },
  digest: { day: 'Mon', hour: 7 },
} as const;

/** A site may override any market, alert or task value; the rest comes from the global ones. */
export const SiteTuning = z.object({
  market: z.object(market).partial().optional(),
  alerts: z.object(alerts).partial().optional(),
  tasks: z.object(tasks).partial().optional(),
});
export type SiteTuning = z.infer<typeof SiteTuning>;

const withDefaults = <S extends z.ZodRawShape>(shape: S, defaults: Record<keyof S, unknown>) =>
  z.object(
    Object.fromEntries(
      Object.entries(shape).map(([k, v]) => [k, (v as z.ZodType).default(defaults[k as keyof S])]),
    ) as unknown as { [K in keyof S]: z.ZodDefault<S[K]> },
  );

/** The owner's knobs; anything missing falls back to TUNING_DEFAULTS. */
export const Tuning = z.object({
  budget: withDefaults(budget, TUNING_DEFAULTS.budget).prefault({}),
  market: withDefaults(market, TUNING_DEFAULTS.market).prefault({}),
  alerts: withDefaults(alerts, TUNING_DEFAULTS.alerts).prefault({}),
  tasks: withDefaults(tasks, TUNING_DEFAULTS.tasks).prefault({}),
  digest: withDefaults(digest, TUNING_DEFAULTS.digest).prefault({}),
  sites: z.record(z.string().min(1).max(253), SiteTuning).prefault({}),
});
export type Tuning = z.output<typeof Tuning>;
export type TuningInput = z.input<typeof Tuning>;

export type SiteTuned = Pick<Tuning, 'market' | 'alerts' | 'tasks'>;

/** The values that apply to one site: its overrides over the global ones. */
export function tuningFor(t: Tuning, domain: string): SiteTuned {
  const own = t.sites[domain] ?? {};
  return {
    market: over(t.market, own.market),
    alerts: over(t.alerts, own.alerts),
    tasks: over(t.tasks, own.tasks),
  };
}

const over = <T extends object>(
  base: T,
  own: Partial<Record<keyof T, unknown>> | undefined,
): T => ({
  ...base,
  ...Object.fromEntries(Object.entries(own ?? {}).filter(([, v]) => v !== undefined)),
});
