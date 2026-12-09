// Referrer groups for joining analytics with Search Console. AI assistants are checked before
// Google, otherwise gemini.google.com would count as search; ChatGPT often comes with no referrer
// but with utm_source=chatgpt.com, stored as the referrer `utm_source=<value>`.
export type ReferrerGroup = 'google' | 'bing' | 'yandex' | 'duckduckgo' | 'ai' | 'direct' | 'other';

const AI_ASSISTANTS: [RegExp, string][] = [
  [/^((.+\.)?chatgpt\.com|chat\.openai\.com|com\.openai\.chatgpt|chatgpt)$/, 'ChatGPT'],
  [/^((.+\.)?perplexity\.ai|ai\.perplexity\.app\.android|perplexity)$/, 'Perplexity'],
  [/^(gemini\.google\.com|bard\.google\.com|gemini)$/, 'Gemini'],
  [/^(copilot\.microsoft\.com|copilot)$/, 'Copilot'],
  [/^((.+\.)?claude\.ai|claude)$/, 'Claude'],
  [/^(chat\.deepseek\.com|deepseek)$/, 'DeepSeek'],
];

export function aiAssistant(value: string | null | undefined): string | null {
  const host = hostOf((value ?? '').trim());
  return AI_ASSISTANTS.find(([re]) => re.test(host))?.[1] ?? null;
}

export const UTM_REFERRER_PREFIX = 'utm_source=';

const GOOGLE_HOST = /(^|\.)google(\.[a-z]{2,3}){1,2}$/;
const GOOGLE_ANDROID = /^com\.google\.android\.googlequicksearchbox$/;

export function referrerGroup(referrer: string | null | undefined): ReferrerGroup {
  const raw = (referrer ?? '').trim().toLowerCase();
  if (raw === '') return 'direct';

  const host = hostOf(raw);
  const ai = host.startsWith(UTM_REFERRER_PREFIX)
    ? aiAssistant(host.slice(UTM_REFERRER_PREFIX.length))
    : aiAssistant(host);
  if (ai) return 'ai';
  if (host === 'google' || GOOGLE_HOST.test(host) || GOOGLE_ANDROID.test(host)) return 'google';
  if (host === 'bing' || /(^|\.)bing\.com$/.test(host)) return 'bing';
  if (host === 'yandex' || /(^|\.)yandex\.[a-z.]+$/.test(host) || host === 'ya.ru') return 'yandex';
  if (host === 'duckduckgo' || /(^|\.)duckduckgo\.com$/.test(host)) return 'duckduckgo';
  return 'other';
}

export function hostOf(ref: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(ref);
  const host = m ? (m[1] ?? '') : (ref.split(/[/?#]/)[0] ?? '');
  return host.toLowerCase().replace(/^www\./, '');
}
