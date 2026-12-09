import { describe, expect, it } from 'vitest';
import {
  diffSnapshots,
  parseTrackedLinks,
  readPage,
  robotsDirectives,
  robotsTightened,
  snapshotOf,
  trackedLinkIssues,
} from './page-watch.ts';

describe('robotsDirectives', () => {
  it('drops comments and blank lines, lowercases the directive key', () => {
    expect(robotsDirectives('# c\nUser-Agent:*\n\nDisallow: /x # tail\n')).toEqual([
      'user-agent: *',
      'disallow: /x',
    ]);
  });
});

describe('robotsTightened', () => {
  const base = 'User-agent: *\nAllow: /\nSitemap: https://x.com/sitemap.xml';
  it('a Content-Signal line and a training-bot group close nothing', () => {
    expect(
      robotsTightened(
        base,
        `${base}\nContent-Signal: search=yes, ai-train=yes\nUser-agent: CCBot\nDisallow: /`,
      ),
    ).toBe(false);
  });
  it('a new Disallow, a new Googlebot group or a dropped Sitemap close pages', () => {
    expect(robotsTightened(base, `${base}\nDisallow: /blog`)).toBe(true);
    const ccbot = `${base}\nUser-agent: CCBot\nDisallow: /`;
    expect(robotsTightened(ccbot, `${ccbot}\nUser-agent: Googlebot\nDisallow: /`)).toBe(true);
    expect(robotsTightened(base, 'User-agent: *\nAllow: /')).toBe(true);
  });
});

describe('readPage', () => {
  it('reads reversed single-quoted attrs, decodes entities, strips h1 tags', () => {
    const html =
      '<html><head><title>A &amp; B</title>' +
      "<meta content='Desc &amp; more' name='description'>" +
      "<link href='https://other.example/x' rel='canonical'>" +
      '<meta name="robots" content="NOINDEX, follow">' +
      '</head><body><h1><span>A</span> B</h1></body></html>';
    expect(readPage(html)).toEqual({
      title: 'A & B',
      metaDescription: 'Desc & more',
      h1: 'A B',
      canonical: 'https://other.example/x',
      noindex: true,
    });
  });
});

describe('diffSnapshots', () => {
  it('a changed title is info, noindex turned on is critical', () => {
    const page = (title: string, robots: string) =>
      `<html><head><title>${title}</title>${robots}</head><body><h1>H</h1></body></html>`;
    const prev = snapshotOf('/', 'https://x.com/', {
      status: 200,
      redirectedTo: null,
      html: page('Old', ''),
    });
    const cur = snapshotOf('/', 'https://x.com/', {
      status: 200,
      redirectedTo: null,
      html: page('New', '<meta name="robots" content="noindex">'),
    });
    expect(diffSnapshots(prev, cur)).toEqual([
      { path: '/', field: 'noindex', before: 'false', after: 'true', severity: 'critical' },
      { path: '/', field: 'title', before: 'Old', after: 'New', severity: 'info' },
    ]);
  });
});

describe('trackedLinkIssues', () => {
  const [short, landing] = parseTrackedLinks(
    'https://go.example/x -> https://a.example/pricing?utm_source=x&utm_campaign=q4\nnot a url\nhttps://a.example/lp?utm_source=ads',
  );
  it('parses links with and without an expected target', () => {
    expect(short).toEqual({
      url: 'https://go.example/x',
      expect: 'https://a.example/pricing?utm_source=x&utm_campaign=q4',
    });
    expect(landing).toEqual({ url: 'https://a.example/lp?utm_source=ads', expect: null });
  });
  it('flags a wrong destination and every utm the redirect lost', () => {
    if (!short || !landing) throw new Error('parse');
    expect(
      trackedLinkIssues(short, {
        url: 'https://a.example/pricing/?utm_source=x&utm_campaign=q4',
        status: 200,
      }),
    ).toEqual([]);
    expect(
      trackedLinkIssues(short, { url: 'https://a.example/?utm_source=x', status: 200 }),
    ).toEqual(['lands on https://a.example/, not https://a.example/pricing', 'drops utm_campaign']);
    expect(trackedLinkIssues(landing, { url: 'https://a.example/lp', status: 200 })).toEqual([
      'drops utm_source',
    ]);
    expect(trackedLinkIssues(landing, { url: 'https://a.example/lp', status: 0 })).toEqual([
      'answers nothing',
    ]);
  });
});
