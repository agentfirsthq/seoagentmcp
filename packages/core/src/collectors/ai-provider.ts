import type { Citation, Engine } from '../ai-answers.ts';
import { type Market, MarketError } from './treg.ts';

// note: paths and prices come from docs/14 and have never run with a live key; AI Mode goes live because
// docs/14 lists no queue path for it (a queue would cost less), Litescrape is not wired (request shape unknown).
export const AI_PROVIDER = {
  chatgpt: {
    post: '/ai_optimization/chat_gpt/llm_scraper/task_post',
    get: (id: string) => `/ai_optimization/chat_gpt/llm_scraper/task_get/advanced/${id}`,
    usd: 0.0012,
  },
  google_ai_mode: { live: '/serp/google/ai_mode/live/advanced', usd: 0.004 },
} as const;
export type ProviderEngine = keyof typeof AI_PROVIDER;
export const PROVIDER_ENGINES = Object.keys(AI_PROVIDER) as ProviderEngine[];
export const isProviderEngine = (e: Engine): e is ProviderEngine => e in AI_PROVIDER;

const LOCATIONS: Record<string, number> = {
  US: 2840,
  GB: 2826,
  CA: 2124,
  AU: 2036,
  DE: 2276,
  FR: 2250,
  ES: 2724,
  IT: 2380,
  NL: 2528,
  BR: 2076,
  IN: 2356,
};

/** `en-US` becomes language `en` and the DataForSEO location of US; null when the country is not in the table. */
export function providerBody(prompt: string, locale: string) {
  const [language, country] = locale.split('-');
  const location = LOCATIONS[(country ?? '').toUpperCase()];
  return language && location
    ? { keyword: prompt, language_code: language.toLowerCase(), location_code: location }
    : null;
}

type Source = { url?: string | null; title?: string | null };
type Item = {
  markdown?: string | null;
  text?: string | null;
  sources?: Source[] | null;
  references?: Source[] | null;
};
type Result = Item & { items?: Item[] | null; model_name?: string | null; model?: string | null };

export function providerAnswer(result: unknown): {
  text: string;
  citations: Citation[];
  model?: string;
} {
  const r = (result ?? {}) as Result;
  const parts = [r, ...(r.items ?? [])];
  const text = parts.map((i) => i.markdown ?? i.text ?? '').find((t) => t.trim()) ?? '';
  const citations = parts
    .flatMap((i) => [...(i.sources ?? []), ...(i.references ?? [])])
    .flatMap((s) => (s.url ? [{ url: s.url, ...(s.title ? { title: s.title } : {}) }] : []));
  const model = r.model_name ?? r.model;
  return { text, citations, ...(model ? { model } : {}) };
}

export const providerCost = (engine: ProviderEngine) => AI_PROVIDER[engine].usd;

export type Posted = { taskId: string; costUsd: number };

export async function postTask(market: Market, body: object, maxCost: number): Promise<Posted> {
  const r = await market(AI_PROVIDER.chatgpt.post, body, maxCost);
  if (!r.id) throw new MarketError('source_broken', 'DataForSEO returned no task id', r.costUsd);
  return { taskId: r.id, costUsd: r.costUsd };
}

export async function fetchTask(market: Market, taskId: string) {
  const r = await market(AI_PROVIDER.chatgpt.get(taskId), null, 0);
  return r.pending || !r.result ? null : providerAnswer(r.result);
}

export async function runLive(market: Market, body: object, maxCost: number) {
  const r = await market(AI_PROVIDER.google_ai_mode.live, body, maxCost);
  return { ...providerAnswer(r.result), costUsd: r.costUsd };
}
