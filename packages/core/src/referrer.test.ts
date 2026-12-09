import { describe, expect, it } from 'vitest';
import { aiAssistant, hostOf, referrerGroup } from './referrer.ts';

describe('referrerGroup', () => {
  it('recognises google in every form', () => {
    expect(referrerGroup('google.com')).toBe('google');
    expect(referrerGroup('www.google.com')).toBe('google');
    expect(referrerGroup('https://www.google.co.uk/')).toBe('google');
    expect(referrerGroup('google.com.ua')).toBe('google');
    expect(referrerGroup('android-app://com.google.android.googlequicksearchbox')).toBe('google');
  });

  it('does not confuse google with look-alike domains', () => {
    expect(referrerGroup('notgoogle.com')).toBe('other');
    expect(referrerGroup('google.com.evil.io')).toBe('other');
    expect(referrerGroup('t.co')).toBe('other');
  });

  it('accepts bare engine names as GoatCounter sends them', () => {
    expect(referrerGroup('Google')).toBe('google');
    expect(referrerGroup('Yandex')).toBe('yandex');
    expect(referrerGroup('DuckDuckGo')).toBe('duckduckgo');
    expect(referrerGroup('Yahoo')).toBe('other');
  });

  it('groups other search engines', () => {
    expect(referrerGroup('www.bing.com')).toBe('bing');
    expect(referrerGroup('cn.bing.com')).toBe('bing');
    expect(referrerGroup('yandex.ru')).toBe('yandex');
    expect(referrerGroup('ya.ru')).toBe('yandex');
    expect(referrerGroup('duckduckgo.com')).toBe('duckduckgo');
  });

  it('puts AI assistants in their own group, gemini is not Google search', () => {
    expect(referrerGroup('chatgpt.com')).toBe('ai');
    expect(referrerGroup('https://chatgpt.com/')).toBe('ai');
    expect(referrerGroup('www.perplexity.ai')).toBe('ai');
    expect(referrerGroup('gemini.google.com')).toBe('ai');
    expect(referrerGroup('android-app://com.openai.chatgpt')).toBe('ai');
    expect(referrerGroup('copilot.microsoft.com')).toBe('ai');
    expect(referrerGroup('openai.com')).toBe('other');
    expect(referrerGroup('utm_source=chatgpt.com')).toBe('ai');
    expect(referrerGroup('utm_source=newsletter')).toBe('other');
  });

  it('names the assistant by host or utm_source', () => {
    expect(aiAssistant('https://chatgpt.com/')).toBe('ChatGPT');
    expect(aiAssistant('android-app://com.openai.chatgpt')).toBe('ChatGPT');
    expect(aiAssistant('ChatGPT.com')).toBe('ChatGPT');
    expect(aiAssistant('perplexity')).toBe('Perplexity');
    expect(aiAssistant('gemini.google.com')).toBe('Gemini');
    expect(aiAssistant('google.com')).toBeNull();
    expect(aiAssistant('')).toBeNull();
  });

  it('treats empty as direct', () => {
    expect(referrerGroup('')).toBe('direct');
    expect(referrerGroup(null)).toBe('direct');
    expect(referrerGroup(undefined)).toBe('direct');
  });
});

describe('hostOf', () => {
  it('strips scheme, path and www', () => {
    expect(hostOf('https://www.google.com/search?q=x')).toBe('google.com');
    expect(hostOf('news.ycombinator.com/item?id=1')).toBe('news.ycombinator.com');
    expect(hostOf('WWW.Example.COM')).toBe('example.com');
  });
});
