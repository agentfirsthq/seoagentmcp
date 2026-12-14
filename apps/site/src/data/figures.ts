// Product figures for the feature pages. Each page gets an agent window whose
// answer carries one or more blocks from the design system (src/components/ds).
// Numbers match the demo answer in the page's frontmatter.

export type Tone = 'accent' | 'good' | 'bad' | 'muted'

export interface Series {
  values: (number | null)[]
  tone?: 'accent' | 'prev' | 'faint' | 'bad'
  area?: boolean
  dash?: boolean
  name?: string
}
export interface ChartSpec {
  type: 'chart'
  head?: { v: string; k: string; pill?: { text: string; tone: 'good' | 'bad' } }
  n: number
  series: Series[]
  band?: { lo: number[]; hi: number[]; name?: string }
  shade?: { from: number; to: number; label?: string; hatch?: boolean }
  markers?: { i: number; label: string; tone?: Tone }[]
  dots?: { i: number; s?: number; tone?: Tone; label?: string }[]
  x: { i: number; label: string; m?: boolean }[]
  yMin?: number
  fmt?: 'n' | 'k'
  legend?: boolean
}
export interface KpiSpec {
  type: 'kpis'
  items: { k: string; v: string; d?: string; tone?: Tone }[]
}
export interface BarsSpec {
  type: 'bars'
  title?: string
  stack?: boolean
  items: { label: string; meta?: string; v: string; p: number; tone?: Tone }[]
}
export interface RowsSpec {
  type: 'rows'
  title?: string
  items: { label: string; meta?: string; chip: string; tone?: Tone; spark?: number[] }[]
}
export interface SitesSpec {
  type: 'sites'
  title?: string
  items: { name: string; v: string; d: string; tone: Tone; note?: string; spark: number[] }[]
}
export interface UnitsSpec {
  type: 'units'
  per: string
  items: { label: string; meta?: string; v: string; n: number }[]
}
// Before/after verdict. start = ISO date of the first "pre" day; the change lands on day pre.length.
export interface VerdictSpec {
  type: 'verdict'
  label: string
  m?: string
  start: string
  pre: number[]
  post: number[]
  span?: number
  alert?: boolean
}
export interface DotsSpec {
  type: 'dots'
  label: string
  start: string
  values: number[]
  hollow?: number
  mark?: { i: number; label: string }
}
export interface GlowSpec {
  type: 'glow'
  head?: ChartSpec['head']
  label: string
  past: number[]
  up: number[]
  flat: number[]
  upLabel: string
  flatLabel: string
  x: { i: number; label: string }[]
}
export type Block = ChartSpec | KpiSpec | BarsSpec | RowsSpec | SitesSpec | UnitsSpec | VerdictSpec | DotsSpec | GlowSpec

export type SatSpec = { kind: 'alert'; t?: string; m: string } | { kind: 'verdict'; k: string; v: string; s: string }

export interface Figure {
  sat?: SatSpec
  blocks: Block[]
}

// Deterministic wobble so the charts look like real daily data and stay the same on every build.
function rand(seed: number) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}
function walk(n: number, seed: number, f: (i: number) => number, amp: number, weekly = 0) {
  const r = rand(seed)
  return Array.from({ length: n }, (_, i) => {
    const weekend = weekly && (i % 7 === 5 || i % 7 === 6) ? -weekly : 0
    return Math.round(f(i) * (1 + weekend + (r() - 0.5) * amp))
  })
}
const step = (at: number, a: number, b: number) => (i: number) => (i < at ? a : b)

// why-did-my-traffic-drop: 21 days of clicks to /pricing, title changed on day 11 (Nov 12).
const dropClicks = walk(21, 7, step(11, 172, 132), 0.08, 0.12)
const dropPrev = walk(21, 19, () => 168, 0.08, 0.12)

// did-my-seo-change-work: 14 days before, 15 days after (day 14 verdict). Site trend as a band.
const cwN = 43
const cwPage = walk(29, 3, (i) => (i < 14 ? 41 : 41 + Math.min(9, (i - 14) * 1.1)), 0.07)
const cwMid = Array.from({ length: cwN }, (_, i) => 41 * (1 + 0.04 * Math.max(0, i - 14) / 14))
const cwLo = cwMid.map((v) => v * 0.93)
const cwHi = cwMid.map((v) => v * 1.07)

// ai-visibility: ChatGPT visits per day, docs rewrite on day 28.
const aiVisits = walk(56, 11, (i) => (i < 28 ? 32 : 32 + Math.min(12, (i - 28) * 0.9)), 0.16)

// search-console-history: weekly clicks Sep to Jan, the same mid-November dip every year.
const hN = 20
const dip = (i: number) => (i >= 10 && i <= 11 ? 0.89 : i === 12 ? 0.95 : 1)
const h26 = walk(hN, 5, (i) => 9400 * (1 + i * 0.006) * dip(i), 0.03).map((v, i) => (i <= 12 ? v : null))
const h25 = walk(hN, 9, (i) => 7900 * (1 + i * 0.005) * dip(i), 0.03)
const h24 = walk(hN, 13, (i) => 6200 * (1 + i * 0.005) * dip(i), 0.03)

// page-not-indexed: /docs/setup clicks, out of the index on Nov 18 (day 23).
const idxClicks = walk(28, 17, (i) => (i < 23 ? 22 : Math.max(1, 22 - (i - 22) * 6)), 0.18)

// search-traffic-alerts: 28 days with the normal range; the last days fall below it.
const alN = 28
const alMid = Array.from({ length: alN }, () => 168)
const alClicks = walk(alN, 23, (i) => (i < 22 ? 168 : 168 - Math.min(40, (i - 21) * 9)), 0.04)
const alLo = alMid.map((v) => v * 0.9)
const alHi = alMid.map((v) => v * 1.1)

const spark = (seed: number, trend: number) => walk(14, seed, (i) => 100 * (1 + (trend * i) / 13), 0.08)

export const FIGURES: Record<string, Figure> = {
  'why-did-my-traffic-drop': {
    blocks: [
      {
        type: 'chart',
        head: { v: '927', k: 'clicks a week to /pricing', pill: { text: 'CTR, not ranking', tone: 'bad' } },
        n: 21,
        series: [
          { values: dropPrev, tone: 'faint', dash: true, name: 'Previous 3 weeks' },
          { values: dropClicks, tone: 'accent', area: true, name: 'Clicks per day' },
        ],
        markers: [{ i: 11, label: 'Title changed', tone: 'bad' }],
        x: [
          { i: 0, label: 'Nov 1' },
          { i: 7, label: 'Nov 8', m: true },
          { i: 11, label: 'Nov 12' },
          { i: 20, label: 'Nov 21' },
        ],
        yMin: 0,
        legend: true,
      },
      {
        type: 'kpis',
        items: [
          { k: 'Clicks', v: '−23%', d: '1,204 → 927 a week', tone: 'bad' },
          { k: 'Impressions', v: '−1%', d: 'Demand held', tone: 'muted' },
          { k: 'Avg position', v: '3.1', d: 'Unchanged', tone: 'muted' },
          { k: 'CTR', v: '4.3%', d: 'Was 5.6%', tone: 'bad' },
        ],
      },
    ],
  },

  'did-my-seo-change-work': {
    sat: { kind: 'verdict', k: 'Day 14 verdict', v: 'Helped', s: '+23% vs. +4% forecast for the rest of the site' },
    blocks: [
      {
        type: 'chart',
        head: { v: '50', k: 'clicks a day, was 41', pill: { text: '+23%', tone: 'good' } },
        n: cwN,
        band: { lo: cwLo, hi: cwHi, name: 'Untouched pages' },
        series: [{ values: cwPage, tone: 'accent', area: true, name: '/pricing' }],
        shade: { from: 28, to: 42, label: 'Day 28 · Dec 24', hatch: true },
        markers: [
          { i: 14, label: 'Title changed' },
          { i: 28, label: 'Day 14', tone: 'good' },
        ],
        dots: [{ i: 28, tone: 'good' }],
        x: [
          { i: 0, label: '−14 d' },
          { i: 14, label: 'Change' },
          { i: 21, label: 'Day 7', m: true },
          { i: 28, label: 'Day 14' },
          { i: 42, label: 'Day 28' },
        ],
        yMin: 30,
        legend: true,
      },
    ],
  },

  'seo-quick-wins': {
    blocks: [
      {
        type: 'bars',
        title: 'Tasks ranked by expected clicks a week',
        items: [
          { label: 'Rewrite title', meta: '/blog/pricing-guide · pos 6.2 · CTR 1.8%', v: '+120', p: 100, tone: 'accent' },
          { label: 'Answer 9 queries', meta: '/docs/setup · pos 8.4', v: '+74', p: 62 },
          { label: 'Update content', meta: '/blog/seo-checklist · pos 11.3', v: '+51', p: 43 },
          { label: 'Add internal links', meta: '/features/alerts · pos 7.9', v: '+33', p: 28 },
          { label: 'Merge duplicates', meta: '/blog/gsc-guide · 2 URLs', v: '+18', p: 15 },
        ],
      },
    ],
  },

  'ai-visibility': {
    blocks: [
      {
        type: 'chart',
        head: { v: '1,240', k: 'ChatGPT visits, 28 days', pill: { text: '+38%', tone: 'good' } },
        n: 56,
        series: [{ values: aiVisits, tone: 'accent', area: true, name: 'Visits from ChatGPT' }],
        markers: [{ i: 28, label: 'Docs rewrite' }],
        x: [
          { i: 0, label: 'Sep 26' },
          { i: 14, label: 'Oct 10', m: true },
          { i: 28, label: 'Oct 24' },
          { i: 55, label: 'Nov 20' },
        ],
        yMin: 0,
      },
      {
        type: 'bars',
        title: 'AI signals for /docs/setup, 28 days',
        items: [
          { label: 'ChatGPT', meta: 'Visits · GA4', v: '1,240', p: 100, tone: 'accent' },
          { label: 'Perplexity', meta: 'Visits · GA4', v: '310', p: 25 },
          { label: 'Copilot', meta: 'Citations · Bing', v: '96', p: 8 },
          { label: 'GPTBot', meta: 'Crawls · Cloudflare', v: '14', p: 2 },
        ],
      },
    ],
  },

  'google-search-console-mcp': {
    blocks: [
      {
        type: 'rows',
        title: 'Clicks this week vs. last week, 7 sites',
        items: [
          { label: 'acme.com', meta: '−412 clicks · /pricing', chip: '−9%', tone: 'bad', spark: spark(2, -0.12) },
          { label: 'acme.io', meta: '4,120 clicks', chip: '+2%', tone: 'muted', spark: spark(4, 0.02) },
          { label: 'northwind.dev', meta: '2,890 clicks', chip: '+4%', tone: 'good', spark: spark(6, 0.05) },
          { label: 'globex.app', meta: '1,760 clicks', chip: '−1%', tone: 'muted', spark: spark(8, -0.01) },
          { label: 'initech.co', meta: '980 clicks', chip: '+1%', tone: 'muted', spark: spark(10, 0.01) },
        ],
      },
    ],
  },

  'search-console-history': {
    blocks: [
      {
        type: 'chart',
        head: { v: '−11%', k: 'the same two weeks, every year', pill: { text: 'Normal for you', tone: 'good' } },
        n: hN,
        series: [
          { values: h24, tone: 'faint', name: '2024' },
          { values: h25, tone: 'prev', dash: true, name: '2025' },
          { values: h26, tone: 'accent', name: '2026' },
        ],
        shade: { from: 9.5, to: 11.5, label: 'Mid-November' },
        dots: [{ i: 12, s: 2, tone: 'accent' }],
        x: [
          { i: 0, label: 'Sep' },
          { i: 4, label: 'Oct' },
          { i: 9, label: 'Nov' },
          { i: 13, label: 'Dec' },
          { i: 18, label: 'Jan', m: true },
        ],
        yMin: 0,
        fmt: 'k',
        legend: true,
      },
    ],
  },

  'page-not-indexed': {
    blocks: [
      {
        type: 'chart',
        head: { v: '640', k: 'clicks last month to /docs/setup', pill: { text: 'Out of index', tone: 'bad' } },
        n: 28,
        series: [{ values: idxClicks, tone: 'accent', area: true, name: 'Clicks per day' }],
        markers: [{ i: 23, label: 'Left the index', tone: 'bad' }],
        x: [
          { i: 0, label: 'Oct 27' },
          { i: 10, label: 'Nov 6', m: true },
          { i: 23, label: 'Nov 18' },
        ],
        yMin: 0,
      },
      {
        type: 'rows',
        title: 'Top 100 pages by clicks, checked daily',
        items: [
          { label: '/docs/setup', meta: 'Crawled, currently not indexed · since Nov 18', chip: 'Out', tone: 'bad' },
          { label: '/pricing', meta: 'Submitted and indexed', chip: 'Indexed', tone: 'good' },
          { label: '/blog/pricing-guide', meta: 'Submitted and indexed', chip: 'Indexed', tone: 'good' },
          { label: '97 more pages', meta: 'All indexed', chip: 'Indexed', tone: 'good' },
        ],
      },
    ],
  },

  'search-traffic-alerts': {
    sat: { kind: 'alert', t: 'Telegram', m: '/pricing lost 23% of clicks this week' },
    blocks: [
      {
        type: 'chart',
        head: { v: '128', k: 'clicks yesterday, normal 151–185', pill: { text: 'z = −2.6', tone: 'bad' } },
        n: alN,
        band: { lo: alLo, hi: alHi, name: 'Normal range' },
        series: [{ values: alClicks, tone: 'accent', name: 'Clicks per day' }],
        dots: [{ i: 26, tone: 'bad', label: 'Alert sent' }],
        x: [
          { i: 0, label: 'Oct 25' },
          { i: 14, label: 'Nov 8', m: true },
          { i: 27, label: 'Nov 21' },
        ],
        yMin: 80,
        legend: true,
      },
    ],
  },

  integrations: {
    blocks: [
      {
        type: 'kpis',
        items: [
          { k: 'Search clicks · Search Console', v: '−23%', d: 'Nov 8–21', tone: 'bad' },
          { k: 'Signups from /pricing · GA4', v: '41', d: 'Was 58', tone: 'bad' },
        ],
      },
      {
        type: 'rows',
        title: 'Sources',
        items: [
          { label: 'Google Search Console', meta: 'Clicks, queries, index status', chip: 'Connected', tone: 'good' },
          { label: 'Google Analytics 4', meta: 'Visits, signups, AI referrals', chip: 'Connected', tone: 'good' },
          { label: 'Bing Webmaster Tools', meta: 'Bing clicks, crawl health', chip: 'Connected', tone: 'good' },
          { label: 'Umami · Cloudflare', meta: 'Visits, AI crawlers', chip: 'Connected', tone: 'good' },
          { label: 'DataForSEO or treg.to', meta: 'Search volumes, SERP snapshots', chip: 'Your key', tone: 'muted' },
        ],
      },
    ],
  },

  'seo-for-agencies': {
    blocks: [
      {
        type: 'sites',
        title: '24 client sites · 3 need attention',
        items: [
          { name: 'Northwind', v: '−18%', d: 'Core update', tone: 'bad', spark: spark(21, -0.2) },
          { name: 'Acme', v: '2 pages', d: 'Out of index', tone: 'bad', spark: spark(22, -0.06) },
          { name: 'Globex', v: 'Hurt', d: 'Day 14 verdict', tone: 'bad', spark: spark(23, -0.04) },
          { name: 'Initech', v: '+6%', d: 'Clicks', tone: 'good', spark: spark(24, 0.07) },
          { name: 'Umbrella', v: '+2%', d: 'Clicks', tone: 'muted', spark: spark(25, 0.02) },
          { name: 'Hooli', v: '+11%', d: 'Helped verdict', tone: 'good', spark: spark(26, 0.12) },
        ],
      },
    ],
  },
}

// Landing page: the same blocks, drawn for the hero and the section tiles.
export const LANDING = {
  // Clicks a week to /blog/pricing-guide: flat at position 6 with a weak CTR, and the gain a better title should bring.
  hero: {
    type: 'glow',
    head: { v: '250', k: 'clicks a week to /blog/pricing-guide', pill: { text: '+120 a week possible', tone: 'good' } },
    label: 'Clicks a week to /blog/pricing-guide: flat at about 250, forecast 370 with a new title',
    past: [244, 238, 251, 236, 247, 231, 245, 250],
    up: [250, 292, 331, 358, 370],
    flat: [250, 247, 252, 246, 250],
    upLabel: 'With a new title',
    flatLabel: 'As is',
    x: [
      { i: 0, label: 'Sep 1' },
      { i: 11, label: 'Dec 19' },
    ],
  } satisfies GlowSpec,

  // How it works, beat 1: the fixes worth the most clicks, one square per 10 clicks a week.
  find: {
    type: 'units',
    per: '1 square = 10 clicks a week',
    items: [
      { label: 'Rewrite title', meta: '/blog/pricing-guide', v: '+120', n: 12 },
      { label: 'Answer 9 queries', meta: '/pricing', v: '+74', n: 7 },
      { label: 'Update content', meta: '/blog/seo-audit', v: '+51', n: 5 },
    ],
  } satisfies UnitsSpec,

  // How it works, beat 2: 14 days before the new title, 14 after, against the expected range.
  verdict: {
    type: 'verdict',
    label: 'Title',
    start: '2026-10-29',
    pre: [38, 42, 40, 44, 39, 41, 43, 37, 42, 45, 40, 41, 39, 43],
    post: [42, 44, 46, 47, 49, 48, 50, 51, 49, 52, 50, 51, 48, 50],
  } satisfies VerdictSpec,

  // How it works, beat 3: daily clicks to /pricing, the title changed on Nov 12.
  causes: {
    type: 'verdict',
    label: 'Title changed',
    start: '2026-11-01',
    pre: dropClicks.slice(0, 11),
    post: dropClicks.slice(11),
    span: 10,
    alert: true,
  } satisfies VerdictSpec,

  // Bento: one site tile per client, the one that dropped in focus.
  sites: [
    { spark: spark(31, 0.01) },
    { name: 'acme.com', d: '−12%', tone: 'bad', spark: spark(2, -0.12) },
    { name: 'northwind.io', d: '+9%', tone: 'good', spark: spark(6, 0.09) },
    { spark: spark(33, 0) },
    { spark: spark(35, 0.02) },
    { spark: spark(37, -0.01) },
    { spark: spark(39, 0.03) },
    { spark: spark(41, 0) },
  ] as { name?: string; d?: string; tone?: Tone; spark: number[] }[],

  wins: {
    type: 'rows',
    items: [
      { label: '/blog/mcp-guide', meta: '#11 → page 1', chip: '+420/mo', tone: 'good' },
      { label: '/features', meta: '#9 → top 5', chip: '+260/mo', tone: 'good' },
      { label: '/docs/setup', meta: '#14 → top 10', chip: '+110/mo', tone: 'muted' },
    ],
  } satisfies RowsSpec,

  index: {
    type: 'rows',
    items: [
      { label: '/', chip: 'Indexed', tone: 'good' },
      { label: '/pricing', chip: 'Indexed', tone: 'good' },
      { label: '/blog/mcp-guide', meta: 'Crawled, not indexed since Nov 18', chip: 'Dropped', tone: 'bad' },
      { label: '/docs', chip: 'Indexed', tone: 'good' },
    ],
  } satisfies RowsSpec,

  aiv: {
    type: 'bars',
    items: [
      { label: 'ChatGPT visitors', meta: '+38% vs. previous 28 days', v: '1,240', p: 78, tone: 'accent' },
      { label: 'Perplexity visitors', meta: '+12%', v: '412', p: 34, tone: 'accent' },
      { label: 'Cited in AI answers', meta: 'ChatGPT, Perplexity, Claude', v: '6 of 9', p: 67 },
      { label: 'AI crawler visits', meta: 'GPTBot, ClaudeBot, PerplexityBot', v: '8.3k', p: 56 },
      { label: 'Queries with AI Overview', meta: 'Google', v: '4 of 9', p: 44 },
    ],
  } satisfies BarsSpec,
}

// Blog figures, keyed by post id. Numbers come from the post's own table and sources.
export const BLOG_FIGURES: Record<string, Block> = {
  // Core update rollout times from Google's Search Status Dashboard, rounded to whole days.
  'google-algorithm-updates-2025-2026': {
    type: 'units',
    per: '1 square = 1 day of rollout',
    items: [
      { label: 'May 2026', meta: 'core update', v: '11 d 21 h', n: 12 },
      { label: 'March 2026', meta: 'core update', v: '12 d 4 h', n: 12 },
      { label: 'December 2025', meta: 'core update', v: '18 d 2 h', n: 18 },
      { label: 'June 2025', meta: 'core update', v: '16 d 18 h', n: 17 },
      { label: 'March 2025', meta: 'core update', v: '13 d 21 h', n: 14 },
    ],
  } satisfies UnitsSpec,
  // Rows you can pull per site and search type, from Google's documentation.
  'search-console-data-limits': {
    type: 'units',
    per: '1 square = 1,000 rows',
    items: [
      { label: 'API, per day', meta: 'per site and search type', v: '50,000', n: 50 },
      { label: 'API, one request', meta: 'rowLimit', v: '25,000', n: 25 },
      { label: 'Interface and export', meta: 'Performance report', v: '1,000', n: 1 },
    ],
  } satisfies UnitsSpec,
  // Pew Research Center, March 2025 browsing data from 900 US adults: share of Google visits that led to a click.
  'agentic-seo': {
    type: 'units',
    per: '1 square = 1% of Google searches',
    items: [
      { label: 'No AI summary', meta: 'clicked a result', v: '15%', n: 15 },
      { label: 'With AI summary', meta: 'clicked a result', v: '8%', n: 8 },
      { label: 'With AI summary', meta: 'clicked a link in it', v: '1%', n: 1 },
    ],
  } satisfies UnitsSpec,
  // Ahrefs, 300,000 informational keywords: top-ranking page CTR is 34.5% lower with an AI Overview.
  'impressions-up-clicks-down': {
    type: 'units',
    per: '1 square = 2 clicks',
    items: [
      { label: 'No AI Overview', meta: 'top result, same searches', v: '100 clicks', n: 50 },
      { label: 'With AI Overview', meta: 'top result, same searches', v: '65.5 clicks', n: 33 },
    ],
  } satisfies UnitsSpec,
  // Gary Illyes, Search Central Live 2026: typical times; structured data shown at its 2-week upper end.
  'how-long-seo-changes-take': {
    type: 'units',
    per: '1 square = 1 day',
    items: [
      { label: 'New URL discovered', meta: 'typical', v: '~20 hours', n: 1 },
      { label: 'Title or snippet update', meta: 'after the recrawl', v: '1–2 days', n: 2 },
      { label: 'Structured data update', meta: 'upper end', v: 'up to 2 weeks', n: 14 },
      { label: 'Known URL recrawled', meta: 'typical', v: '~30 days', n: 30 },
    ],
  } satisfies UnitsSpec,
  'search-console-vs-ga4': {
    type: 'rows',
    title: 'Which number each reason lowers',
    items: [
      { label: 'GA4 implementation', meta: 'pages without the tag', chip: 'GA4 lower', tone: 'bad' },
      { label: 'Consent and tracking', meta: 'visitors who opt out', chip: 'GA4 lower', tone: 'bad' },
      { label: 'Non-HTML pages', meta: 'PDFs and files', chip: 'GA4 lower', tone: 'bad' },
      { label: 'Bot traffic', meta: 'GA4 drops known bots', chip: 'GA4 lower', tone: 'bad' },
      { label: 'Attribution', meta: 'later visits credited to Google', chip: 'GSC lower', tone: 'good' },
      { label: 'Canonical URLs', meta: 'GSC reports the canonical only', chip: 'GSC lower', tone: 'good' },
      { label: 'Time zone', meta: 'GSC is fixed to Pacific Time', chip: 'Either', tone: 'muted' },
      { label: 'Traffic breakdowns', meta: 'web, image, video, Discover', chip: 'Either', tone: 'muted' },
    ],
  } satisfies RowsSpec,
  'ai-overviews-ai-mode-search-console': {
    type: 'rows',
    title: 'How Search Console counts each surface',
    items: [
      { label: 'AI Overview', meta: 'every link in the block', chip: 'one shared position', tone: 'good' },
      { label: 'AI Mode', meta: 'clicks to external pages', chip: 'results-page rules', tone: 'good' },
      { label: 'AI Mode follow-up', meta: 'next question in the chat', chip: 'new query', tone: 'muted' },
      { label: 'Search Labs', meta: 'experiments', chip: 'not counted', tone: 'bad' },
      { label: 'Generative AI report', meta: 'separate report', chip: 'clicks since Dec 1, 2026', tone: 'good' },
    ],
  } satisfies RowsSpec,
}
