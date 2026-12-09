import { describe, expect, it } from 'vitest';
import { normalizePath } from './normalize-path.ts';

describe('normalizePath', () => {
  it('the root is always /', () => {
    for (const p of [
      'https://example.com',
      'https://example.com/',
      '/',
      '',
      'https://example.com/?utm=x',
    ])
      expect(normalizePath(p)).toBe('/');
  });

  it('strips scheme and host', () => {
    expect(normalizePath('https://example.com/blog/post')).toBe('/blog/post');
    expect(normalizePath('http://www.example.com/blog/post')).toBe('/blog/post');
    expect(normalizePath('//example.com/blog/post')).toBe('/blog/post');
  });

  it('strips query and fragment', () => {
    expect(normalizePath('/blog/post?ref=tg')).toBe('/blog/post');
    expect(normalizePath('/blog/post#section')).toBe('/blog/post');
    expect(normalizePath('/blog/post?a=1#x')).toBe('/blog/post');
  });

  it('GSC, GoatCounter and Umami agree on one key', () => {
    const gsc = normalizePath('https://example.org/Novels/Some-Title/?hl=ru');
    expect(gsc).toBe('/novels/some-title');
    expect(normalizePath('/novels/some-title?from=feed')).toBe(gsc);
    expect(normalizePath('/novels/some-title/')).toBe(gsc);
  });

  it('decodes percent-encoding and survives a broken one', () => {
    expect(normalizePath('/blog/caf%C3%A9')).toBe('/blog/café');
    expect(normalizePath('/blog/hello%20world')).toBe('/blog/hello world');
    expect(normalizePath('/blog/100%')).toBe('/blog/100%');
  });

  it('collapses repeated slashes and adds the leading one', () => {
    expect(normalizePath('blog//post')).toBe('/blog/post');
    expect(normalizePath('https://x.com//a///b/')).toBe('/a/b');
  });
});
