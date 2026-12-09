import { JS_ONLY_MAX_TEXT } from './ai-insights.ts';
import { AI_CRAWLERS } from './collectors/cloudflare.ts';
import { normalizePath } from './normalize-path.ts';
import { broken, readPage, robotsBlocks, visibleTextLength } from './page-watch.ts';
import { schemaTypes } from './pr-bot.ts';
import { publicFetch } from './public-url.ts';

export type AuditFacts = {
  url: string;
  status: number;
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  canonical: string | null;
  noindex: boolean;
  textLength: number | null;
  schemaTypes: string[];
  blockedBots: string[];
  llmsTxt: boolean;
  sitemap: boolean;
};

export type AuditFix = { check: string; fix: string };

const SEARCH_BOTS = [
  'Googlebot',
  'Bingbot',
  ...AI_CRAWLERS.filter((c) => c.category !== 'training').map((c) => c.bot),
];

/** Every failed check, worst first: a page nobody can read beats a missing nicety. */
export function auditFixes(f: AuditFacts): AuditFix[] {
  const path = normalizePath(new URL(f.url).pathname);
  const canonicalPath = f.canonical ? normalizePath(new URL(f.canonical, f.url).pathname) : null;
  const checks: [boolean, AuditFix][] = [
    [
      broken(f.status),
      { check: 'status', fix: `The page answers ${f.status || 'nothing'}; make it answer 200.` },
    ],
    [
      f.noindex,
      { check: 'noindex', fix: 'Remove the noindex robots tag, or search engines drop the page.' },
    ],
    [
      f.blockedBots.length > 0,
      {
        check: 'robots',
        fix: `robots.txt blocks ${f.blockedBots.join(', ')} from this page; allow them.`,
      },
    ],
    [
      canonicalPath !== null && canonicalPath !== path,
      {
        check: 'canonical',
        fix: `The canonical points to ${f.canonical}; point it at the page itself.`,
      },
    ],
    [
      f.textLength !== null && f.textLength < JS_ONLY_MAX_TEXT,
      {
        check: 'js_only',
        fix: `Only ${f.textLength} characters of text arrive without JavaScript; render the content on the server, AI crawlers do not run scripts.`,
      },
    ],
    [
      !f.title,
      { check: 'title', fix: 'Add a title that names what the page offers and for whom.' },
    ],
    [!f.h1, { check: 'h1', fix: 'Add one H1 that states the page topic.' }],
    [
      !f.metaDescription,
      {
        check: 'meta_description',
        fix: 'Add a meta description: the answer in one sentence and a reason to click.',
      },
    ],
    [
      f.schemaTypes.includes('invalid'),
      { check: 'schema', fix: 'A JSON-LD block does not parse; fix its syntax.' },
    ],
    [
      f.schemaTypes.length === 0,
      {
        check: 'schema',
        fix: 'Add JSON-LD (Organization, plus Product, FAQPage or Article as the page fits).',
      },
    ],
    [!f.sitemap, { check: 'sitemap', fix: 'Publish /sitemap.xml and name it in robots.txt.' }],
    [
      !f.llmsTxt,
      { check: 'llms_txt', fix: 'Publish /llms.txt with the key pages and one line on each.' },
    ],
  ];
  return checks.filter(([failed]) => failed).map(([, fix]) => fix);
}

const AUDIT_UA = 'seoagentmcp audit';

async function getText(url: string, fetcher: typeof fetch) {
  const got = await publicFetch(
    url,
    { headers: { 'user-agent': AUDIT_UA }, signal: AbortSignal.timeout(10_000) },
    fetcher,
  ).catch(() => null);
  if (!got) return { status: 0, body: null, url };
  const body = got.res.ok ? await got.res.text().catch(() => null) : null;
  return { status: got.res.status, body, url: got.url };
}

/** Reads a public page and its site files the way a crawler does; needs no account or connection. */
export async function auditPage(url: string, fetcher: typeof fetch = fetch): Promise<AuditFacts> {
  const origin = new URL(url).origin;
  const [page, robots, llms, sitemap] = await Promise.all([
    getText(url, fetcher),
    getText(`${origin}/robots.txt`, fetcher),
    getText(`${origin}/llms.txt`, fetcher),
    getText(`${origin}/sitemap.xml`, fetcher),
  ]);
  const fields = page.body
    ? readPage(page.body)
    : { title: null, metaDescription: null, h1: null, canonical: null, noindex: false };
  const path = normalizePath(new URL(page.url).pathname);
  const sitemapNamed = /^sitemap:/im.test(robots.body ?? '');
  return {
    url: page.url,
    status: page.status,
    ...fields,
    textLength: page.body ? visibleTextLength(page.body) : null,
    schemaTypes: page.body ? schemaTypes(page.body) : [],
    blockedBots: robots.body
      ? SEARCH_BOTS.filter((bot) => robotsBlocks(robots.body ?? '', bot.toLowerCase(), path))
      : [],
    llmsTxt: llms.status === 200 && Boolean(llms.body?.trim()) && !/^\s*</.test(llms.body ?? ''),
    sitemap:
      (sitemap.status === 200 && /<(urlset|sitemapindex)/i.test(sitemap.body ?? '')) ||
      sitemapNamed,
  };
}
