import { describe, expect, it } from 'vitest';
import { donorCandidates, linksTo, pickDonors } from './link-donors.ts';
import { words } from './missing-page.ts';

const origin = 'https://acme.com';
const topic = words('invoice generator free invoice maker');
const row = (path: string, query: string, impressions: number) => ({
  path,
  query,
  impressions,
  posw: impressions * 12,
});

describe('link donors', () => {
  it('picks the 5 pages without a link from 6 with impressions, by impressions (spec fixture)', () => {
    const rows = [
      row('/blog/billing', 'free invoice generator online', 900),
      row('/blog/billing', 'pricing', 5000),
      row('/blog/payments', 'invoice payment terms', 5000),
      row('/pricing', 'invoice generator cost', 700),
      row('/blog/tax', 'tax invoice maker', 500),
      row('/blog/receipts', 'receipt and invoice generator', 400),
      row('/guides/clients', 'client invoice maker', 300),
      row('/about', 'invoices maker', 200),
      row('/careers', 'careers acme', 9000),
      row('/invoice-generator', 'invoice generator', 50),
    ];
    const candidates = donorCandidates(rows, topic, '/invoice-generator');
    expect(candidates.map((c) => c.path)).toEqual([
      '/blog/billing',
      '/pricing',
      '/blog/tax',
      '/blog/receipts',
      '/guides/clients',
      '/about',
    ]);
    expect(candidates[0]).toMatchObject({
      impressions: 900,
      anchor: 'free invoice generator online',
    });

    const page = (p: string) => `<p>About ${p}.</p><p>Make an invoice in a minute.</p>`;
    const html = new Map(candidates.map((c) => [c.path, page(c.path)]));
    html.set('/pricing', '<p>See the <a href="/Invoice-Generator/">invoice generator</a>.</p>');
    const donors = pickDonors(candidates, html, origin, '/invoice-generator', topic);
    expect(donors.map((d) => d.path)).toEqual([
      '/blog/billing',
      '/blog/tax',
      '/blog/receipts',
      '/guides/clients',
      '/about',
    ]);
    expect(donors[0]?.paragraph).toBe('Make an invoice in a minute.');
  });

  it('counts a link only to the same page on the same site', () => {
    const at = (href: string) =>
      linksTo(`<a class="x" href='${href}'>x</a>`, `${origin}/blog/a`, '/invoice-generator');
    expect(at('https://www.acme.com/invoice-generator?ref=blog#top')).toBe(true);
    expect(at('../invoice-generator')).toBe(true);
    expect(at('//acme.com/invoice-generator/')).toBe(true);
    expect(at('https://other.com/invoice-generator')).toBe(false);
    expect(at('/invoice-generator-old')).toBe(false);
  });
});
