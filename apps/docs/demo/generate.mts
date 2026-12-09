import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { EvidenceRef, Outcome } from '../../../packages/contracts/src/index.ts';
import {
  AgentClient,
  Alert,
  Budget,
  Change,
  Dashboard,
  evidenceId,
  GscProperty,
  MetricSeries,
  Opportunity,
  PageDetail,
  PageRow,
  QueryRow,
  Site,
  Summary,
  Task,
  ToolCall,
  Verdict,
} from '../../../packages/contracts/src/index.ts';

// note: fully fictional data on the reserved .example TLD; seeded PRNG only, so every run writes identical files.

const OUT = `${import.meta.dirname}/../../../packages/contracts/fixtures`;
const END = '2026-11-17';
const TODAY = '2026-11-20';
const DAY_MS = 86_400_000;

const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
const stamp = (d: string, hm = '07:00') => `${d}T${hm}:00.000Z`;
const START = addDays(END, -89);
const CUR = { from: addDays(END, -27), to: END };
const PREV = { from: addDays(END, -55), to: addDays(END, -28) };

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10_000) / 10_000;
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const share = (x: number) => `${(x * 100).toFixed(1)}%`;
const pctText = (x: number) => {
  const r = Math.round(x * 100);
  return `${r < 0 ? '−' : r > 0 ? '+' : ''}${Math.abs(r)}%`;
};

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
type Rng = () => number;
const seedOf = (s: string) =>
  Number.parseInt(createHash('sha1').update(s).digest('hex').slice(0, 8), 16);
const gauss = (r: Rng) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
function poisson(r: Rng, lambda: number) {
  if (lambda <= 0) return 0;
  if (lambda >= 40) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gauss(r)));
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= r();
  } while (p > limit);
  return k - 1;
}
function uuid(name: string) {
  const h = createHash('sha1').update(name).digest();
  h[6] = ((h[6] ?? 0) & 0x0f) | 0x50;
  h[8] = ((h[8] ?? 0) & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const CTR_AT = [0.28, 0.15, 0.1, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.017];
function expCtr(p: number) {
  if (p <= 1) return 0.28;
  if (p >= 10) return 0.017 * Math.exp(-0.16 * (p - 10));
  const i = Math.floor(p) - 1;
  const a = CTR_AT[i] ?? 0.017;
  const b = CTR_AT[i + 1] ?? 0.017;
  return a + (b - a) * (p - Math.floor(p));
}

type Source = [kind: 'gsc' | 'bing' | 'ga4' | 'umami' | 'cloudflare' | 'crux', externalId?: string];
type SiteSpec = {
  domain: string;
  name: string;
  tags: string[];
  isDefault: boolean;
  dataFrom: string;
  created: string;
  imp: number[];
  ctr: number[];
  pos: number[];
  weekend: number;
  bumps: [from: string, to: string, factor: number][];
  sources: Source[];
  brokenBing?: string;
  hosts: { host: string; role: 'seo' | 'analytics' }[];
  context: Record<string, string>;
};

const SITES: SiteSpec[] = [
  {
    domain: 'trailgear.example',
    name: 'TrailGear',
    tags: ['shop'],
    isDefault: true,
    dataFrom: '2026-02-12',
    created: '2026-09-02T13:53:56.312Z',
    imp: [3300, 4600, 5300, 5400],
    ctr: [0.0205, 0.0225, 0.0238, 0.024],
    pos: [13.2, 12.1, 11.2, 11.0],
    weekend: 1.08,
    bumps: [['2026-11-12', '2026-11-14', 1.32]],
    sources: [
      ['gsc', 'sc-domain:trailgear.example'],
      ['bing'],
      ['cloudflare'],
      ['crux'],
      ['umami'],
    ],
    hosts: [
      { host: 'trailgear.example', role: 'seo' },
      { host: 'checkout.trailgear.example', role: 'analytics' },
    ],
    context: {
      about:
        'TrailGear is an online shop for hiking and backpacking gear: boots, packs, tents, sleeping bags and rain layers, plus buying guides that bring most of the search traffic.',
      audience:
        'Weekend hikers and first-time backpackers in the US and Canada who research before they buy',
      competitors: 'summitoutfit.example, packlight.example',
      dont_touch: '/checkout/*, /account/*',
      money_pages: '/collections/hiking-boots, /collections/backpacks, /collections/tents',
      notes:
        'Product copy comes from suppliers and is reviewed by hand; guides can be rewritten freely',
      product: 'Hiking and backpacking gear shop with long-form buying guides',
      targets:
        'Grow organic orders from guide traffic; win page 1 for boot, daypack and tent queries',
      'host:checkout.trailgear.example': 'Cart and checkout, analytics only',
    },
  },
  {
    domain: 'bakery-notes.example',
    name: 'Bakery Notes',
    tags: ['blog'],
    isDefault: false,
    dataFrom: '2026-03-04',
    created: '2026-09-02T14:10:41.118Z',
    imp: [2600, 3100, 2750, 2700],
    ctr: [0.031, 0.0295, 0.0275, 0.027],
    pos: [9.1, 8.8, 9.6, 9.8],
    weekend: 1.18,
    bumps: [['2026-11-10', '2026-11-17', 0.87]],
    sources: [['gsc', 'sc-domain:bakery-notes.example'], ['bing']],
    hosts: [{ host: 'bakery-notes.example', role: 'seo' }],
    context: {
      about:
        'Bakery Notes is a recipe blog about bread, rolls, cookies and seasonal bakes, with weighed ingredients and step photos.',
      audience: 'Home bakers who want reliable recipes with grams and clear timings',
      competitors: 'flourandbutter.example',
      dont_touch: '/recipes/pumpkin-bread',
      money_pages: '/recipes/no-knead-sourdough-bread',
      notes: 'Ad slots are fixed by the network; do not move them without asking',
      product: 'Recipe blog with ad revenue and a small newsletter',
      targets: 'Recover traffic after the November core update; keep sourdough on page 1',
    },
  },
  {
    domain: 'fleetbook.example',
    name: 'Fleetbook',
    tags: ['saas'],
    isDefault: false,
    dataFrom: '2026-07-30',
    created: '2026-09-23T09:02:17.540Z',
    imp: [450, 1000, 1450, 1560],
    ctr: [0.0135, 0.0162, 0.0185, 0.019],
    pos: [19.0, 16.0, 13.8, 13.4],
    weekend: 0.55,
    bumps: [],
    sources: [['gsc', 'sc-domain:fleetbook.example'], ['umami']],
    hosts: [
      { host: 'fleetbook.example', role: 'seo' },
      { host: 'app.fleetbook.example', role: 'analytics' },
    ],
    context: {
      about:
        'Fleetbook is fleet maintenance software: service schedules, inspections and cost tracking for fleets of 5 to 50 vehicles.',
      audience: 'Operations managers at small delivery, trades and rental fleets',
      competitors: 'garagepilot.example, wheelwise.example',
      dont_touch: '/changelog',
      money_pages: '/, /pricing, /features/maintenance-schedules',
      notes: 'Positioning is small fleets; avoid enterprise wording',
      product: 'B2B SaaS for fleet maintenance scheduling',
      targets: 'Grow trial signups from search; rank for fleet maintenance software and checklists',
      'host:app.fleetbook.example': 'The product app, analytics only',
    },
  },
  {
    domain: 'cityrunners.example',
    name: 'City Runners',
    tags: ['community'],
    isDefault: false,
    dataFrom: '2026-08-12',
    created: '2026-10-05T16:22:03.904Z',
    imp: [90, 120, 150, 160],
    ctr: [0.02, 0.021, 0.022, 0.022],
    pos: [14.0, 12.5, 11.0, 10.8],
    weekend: 1.1,
    bumps: [],
    sources: [['gsc', 'sc-domain:cityrunners.example'], ['bing']],
    brokenBing: 'Bing Webmaster API key was rejected (401). Search Console keeps collecting.',
    hosts: [{ host: 'cityrunners.example', role: 'seo' }],
    context: {
      about:
        'City Runners is a local running club: weekly group runs, a race calendar and beginner plans.',
      audience: 'Beginner and intermediate runners living near the city',
      competitors: 'riverrunclub.example',
      dont_touch: '/members/*',
      money_pages: '/join',
      notes: 'The race calendar changes every autumn',
      product: 'Running club website with event signups',
      targets: 'More signups for the spring 10K and the beginner group',
    },
  },
];

const ANCHORS = [0, 47.5, 75.5, 89];
function lerp(v: number[], i: number) {
  for (let k = 0; k < 3; k++) {
    const a = ANCHORS[k] ?? 0;
    const b = ANCHORS[k + 1] ?? 0;
    if (i <= b) return (v[k] ?? 0) + ((v[k + 1] ?? 0) - (v[k] ?? 0)) * ((i - a) / (b - a));
  }
  return v[3] ?? 0;
}

type Day = { date: string; imp: number; clicks: number; pos: number | null };
function genDays(s: SiteSpec): Day[] {
  const r = rng(seedOf(s.domain));
  const norm = (5 + 2 * s.weekend) / 7;
  return Array.from({ length: 90 }, (_, i) => {
    const date = addDays(START, i);
    if (date < s.dataFrom) return { date, imp: 0, clicks: 0, pos: null };
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const wk = dow === 0 || dow === 6 ? s.weekend : 1;
    const bump = s.bumps.reduce((f, [a, b, k]) => (date >= a && date <= b ? f * k : f), 1);
    const imp = Math.max(
      0,
      Math.round(((lerp(s.imp, i) * wk) / norm) * bump * (1 + 0.07 * gauss(r))),
    );
    const clicks = Math.min(imp, poisson(r, imp * lerp(s.ctr, i)));
    const pos = imp ? Math.max(1, r2(lerp(s.pos, i) + 0.4 * gauss(r))) : null;
    return { date, imp, clicks, pos };
  });
}

function totals(days: Day[]) {
  const clicks = sum(days.map((d) => d.clicks));
  const impressions = sum(days.map((d) => d.imp));
  const withPos = days.filter((d) => d.pos != null && d.imp > 0);
  const w = sum(withPos.map((d) => d.imp));
  return {
    clicks,
    impressions,
    ctr: impressions ? r4(clicks / impressions) : 0,
    position: w ? r1(sum(withPos.map((d) => (d.pos ?? 0) * d.imp)) / w) : null,
  };
}

const daysBySite = new Map(SITES.map((s) => [s.domain, genDays(s)]));
const inRange = (days: Day[], p: { from: string; to: string }) =>
  days.filter((d) => d.date >= p.from && d.date <= p.to);

const sites = SITES.map((s, idx) => {
  const days = daysBySite.get(s.domain) ?? [];
  const ok = (k: number) =>
    `2026-11-20T03:0${(idx + k) % 10}:${10 + idx * 7 + k * 3}.${100 + k * 111}Z`;
  const slow = (k: number) => `2026-11-15T05:3${(idx + k) % 10}:${12 + idx * 5}.${200 + k * 37}Z`;
  return {
    id: uuid(`site|${s.domain}`),
    domain: s.domain,
    display_name: s.name,
    tags: s.tags,
    is_default: s.isDefault,
    status: 'active' as const,
    hosts: s.hosts,
    sources: s.sources
      .map(([kind, ext], k) => {
        const slowKind = kind === 'bing' || kind === 'crux';
        if (kind === 'bing' && s.brokenBing)
          return {
            kind,
            status: 'broken' as const,
            external_id: null,
            last_success_at: '2026-11-08T05:36:12.402Z',
            last_error: s.brokenBing,
            backfill: null,
          };
        return {
          kind,
          status: 'ok' as const,
          external_id: ext ?? null,
          last_success_at: slowKind ? slow(k) : ok(k),
          last_error: null,
          backfill: null,
        };
      })
      .sort((a, b) => a.kind.localeCompare(b.kind)),
    context: Object.entries(s.context)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value], k) => ({
        key,
        value,
        locked: key === 'dont_touch',
        updated_by: key.startsWith('host:') ? 'import' : 'import:claude',
        updated_at: `2026-11-0${1 + (k % 7)}T${10 + (k % 8)}:07:09.912Z`,
      })),
    data_from: s.dataFrom,
    data_to: END,
    created_at: s.created,
  };
});

const summaries = SITES.map((s) => {
  const days = daysBySite.get(s.domain) ?? [];
  return {
    site: s.domain,
    period: CUR,
    compare: PREV,
    current: totals(inRange(days, CUR)),
    previous: totals(inRange(days, PREV)),
    data_status: 'ok' as const,
    partial_days: 2,
  };
});
const summaryOf = (domain: string) => {
  const s = summaries.find((x) => x.site === domain);
  if (!s) throw new Error(`no summary ${domain}`);
  return s;
};

const series = SITES.flatMap((s) => {
  const days = daysBySite.get(s.domain) ?? [];
  const period = { from: START, to: END };
  const mk = (
    metric: 'clicks' | 'impressions' | 'ctr' | 'position',
    pick: (d: Day) => number | null,
  ) => ({
    site: s.domain,
    metric,
    period,
    points: days.flatMap((d) => {
      const v = pick(d);
      return v == null ? [] : [{ date: d.date, value: v }];
    }),
    partial_from: addDays(END, -1),
  });
  return [
    mk('clicks', (d) => d.clicks),
    mk('impressions', (d) => d.imp),
    mk('ctr', (d) => (d.imp ? r4(d.clicks / d.imp) : 0)),
    mk('position', (d) => (d.imp ? d.pos : null)),
  ];
});

type QOpt = { pd?: number | null; cd?: number | null; m?: number };
type QSpec = [text: string, share: number, off: number, opt?: QOpt];
type PageSpec = { path: string; w: number; pos: number; d: number | null; nq: number; q: QSpec[] };
const pg = (
  path: string,
  w: number,
  pos: number,
  d: number | null,
  nq: number,
  q: QSpec[] = [],
): PageSpec => ({
  path,
  w,
  pos,
  d,
  nq,
  q,
});

const PAGES: Record<string, PageSpec[]> = {
  'trailgear.example': [
    pg('/guides/how-to-choose-hiking-boots', 15, 7.8, 0.34, 214, [
      ['how to choose hiking boots', 0.12, -3.4, { pd: -0.6, cd: 0.28 }],
      ['hiking boots for wide feet', 0.11, 0.8, { pd: 0.4, cd: -0.1, m: 0.45 }],
      ['how should hiking boots fit', 0.08, -1.9, { pd: -0.3, cd: 0.52 }],
      ['hiking boots vs trail runners', 0.08, 2.6, { pd: -1.1, cd: 0.9 }],
      ['how to measure foot for hiking boots', 0.07, 1.1, { pd: 0, cd: 0.12 }],
      ['are waterproof hiking boots worth it', 0.06, 2.2],
      ['hiking boot width guide', 0.05, -0.5, { pd: -0.4, cd: 0.33 }],
      ['how tight should hiking boots be', 0.05, -2.6],
      ['mid vs low hiking boots', 0.045, 0.4],
      ['what to look for in hiking boots', 0.04, 1.5],
      ['hiking boot size guide', 0.04, 3.2, { pd: 1.2, cd: -0.25 }],
      ['hiking boots toe room', 0.035, -0.9],
      ['stiff vs flexible hiking boots', 0.03, 3.1, { pd: null, cd: null }],
      ['do hiking boots need to be waterproof', 0.03, 1.9],
    ]),
    pg('/', 9, 5.9, 0.05, 160, [
      ['trailgear', 0.22, -4.7, { pd: 0, cd: 0.04, m: 1.5 }],
      ['trailgear outdoor', 0.05, -4.6, { m: 1.4 }],
      ['trailgear discount code', 0.04, -4.4, { m: 1.3 }],
      ['trailgear reviews', 0.035, -3.5, { m: 1.2 }],
      ['hiking gear store', 0.06, 6.6],
      ['outdoor gear online', 0.05, 8.3],
      ['buy hiking gear online', 0.04, 7.1],
    ]),
    pg('/collections/hiking-boots', 8, 11.6, 0.18, 130, [
      ['hiking boots', 0.1, 6.2],
      ["men's hiking boots", 0.08, 3.4],
      ["women's hiking boots", 0.08, 2.9],
      ['waterproof hiking boots', 0.09, 1.3],
      ['lightweight hiking boots', 0.05, 0.2],
      ['buy hiking boots online', 0.04, -3.1],
      ['trailgear hiking boots', 0.035, -9.5, { m: 1.4 }],
    ]),
    pg('/guides/best-daypack-for-hiking', 7, 9.8, 0.27, 120, [
      ['best daypack for hiking', 0.13, -1.2],
      ['best hiking daypack', 0.06, 0.4],
      ['daypack for day hikes', 0.05, 1.1],
      ['20l vs 30l daypack', 0.04, -0.3],
      ['what size daypack for hiking', 0.07, 1.4],
      ['best daypack for women', 0.04, 3.6],
      ['best lightweight daypack', 0.05, 0.8],
      ['daypack with hydration bladder', 0.035, 2.2],
    ]),
    pg('/collections/backpacks', 7, 13.4, -0.06, 96, [
      ['hiking backpacks', 0.1, 4.1],
      ['backpacks for hiking', 0.07, 3.2],
      ['trailgear backpacks', 0.03, -11.5, { m: 1.4 }],
      ['waterproof backpack', 0.05, 3.6],
      ['lightweight hiking backpack', 0.05, 1.8],
    ]),
    pg('/guides/sleeping-bag-temperature-ratings', 5.5, 8.4, 0.09, 88, [
      ['sleeping bag temperature ratings', 0.12, -3.8],
      ['comfort vs limit temperature sleeping bag', 0.08, 0.6],
      ['what does 20 degree sleeping bag mean', 0.06, 2.3],
      ['sleeping bag temperature rating explained', 0.07, -2.0],
      ['en rating sleeping bag', 0.05, 1.4],
      ['0 degree sleeping bag', 0.04, 6.5],
    ]),
    pg('/guides/waterproof-vs-water-resistant-jackets', 5, 12.9, -0.18, 84, [
      ['waterproof vs water resistant', 0.12, 0.4],
      ['hardshell vs rain jacket', 0.08, -0.5, { pd: 1.4, cd: -0.3 }],
      ['difference between waterproof and water repellent', 0.06, 1.2],
      ['waterproof jacket rating mm', 0.05, 2.0],
      ['is water resistant good for rain', 0.04, 3.1],
      ['gore-tex vs waterproof', 0.045, 3.1],
    ]),
    pg('/guides/trekking-pole-length', 4.5, 6.7, 0.41, 62, [
      ['trekking pole length', 0.15, -3.4],
      ['how long should trekking poles be', 0.1, -2.2],
      ['trekking pole height chart', 0.07, 0.1],
      ['adjust trekking poles downhill', 0.05, 1.8],
      ['trekking pole size for 5 ft 8', 0.04, 0.6],
    ]),
    pg('/collections/tents', 4.4, 15.2, 0.11, 74, [
      ['backpacking tents', 0.08, 4.6],
      ['buy tent online', 0.05, 3.0],
      ['2 person tent', 0.07, 5.0],
      ['lightweight tents', 0.05, 2.1],
    ]),
    pg('/guides/best-tents-for-beginners', 4, 10.4, 0.22, 66, [
      ['best tent for beginners', 0.12, -1.8],
      ['best beginner camping tent', 0.06, 0.2],
      ['best 3 season tent', 0.05, 2.9],
      ['easy to set up tent', 0.05, 1.3],
    ]),
    pg('/guides/how-to-pack-a-backpack', 3.8, 9.2, -0.09, 58, [
      ['how to pack a hiking backpack', 0.13, -1.3],
      ['backpack packing order', 0.07, 0.4],
      ['how to load a backpack', 0.06, 1.5],
      ['heaviest items in backpack where', 0.04, 2.0],
    ]),
    pg('/guides/hiking-boot-sizing', 3.5, 8.9, 0.02, 54, [
      ['hiking boots size vs shoe size', 0.09, -1.2],
      ['should hiking boots be a size bigger', 0.08, -0.3],
      ['hiking boot size chart', 0.07, 1.0],
    ]),
    pg('/guides/how-to-waterproof-boots', 3.2, 7.3, 0.15, 44, [
      ['how to waterproof hiking boots', 0.15, -2.1],
      ['waterproofing spray for boots', 0.07, 1.9],
      ['wax vs spray boot waterproofing', 0.05, 0.4],
    ]),
    pg('/collections/rain-jackets', 3, 14.6, -0.12, 48, [
      ['rain jackets for hiking', 0.08, 2.0],
      ['waterproof jacket men', 0.06, 5.2],
      ['packable rain jacket', 0.06, 3.0],
    ]),
    pg('/guides/ultralight-backpacking-gear-list', 2.8, 12.3, null, 36, [
      ['ultralight backpacking gear list', 0.12, -4.1],
      ['ultralight gear list for beginners', 0.06, 2.1],
      ['lightweight backpacking checklist', 0.05, 3.0],
    ]),
    pg('/products/summit-30-daypack', 2.6, 8.1, 0.31, 28, [
      ['summit 30 daypack', 0.2, -6.6, { m: 1.4 }],
      ['trailgear summit 30', 0.08, -6.9, { m: 1.4 }],
      ['30l daypack', 0.06, 6.0],
    ]),
    pg('/products/ridgeline-trekking-poles', 2.2, 9.5, 0.12, 22, [
      ['ridgeline trekking poles', 0.16, -7.1, { m: 1.4 }],
      ['carbon trekking poles', 0.05, 6.0],
    ]),
    pg('/products/alpine-2-tent', 2.1, 11.7, 0.08, 20, [
      ['alpine 2 tent', 0.15, -8.9, { m: 1.4 }],
      ['trailgear alpine 2', 0.07, -10.0, { m: 1.4 }],
    ]),
    pg('/guides/layering-for-cold-weather-hiking', 2, 13.1, 0.05, 31, [
      ['how to layer for winter hiking', 0.1, 1.6],
      ['base layer for cold weather hiking', 0.05, 3.0],
    ]),
    pg('/collections/sleeping-bags', 1.9, 16.4, -0.02, 35, [
      ['sleeping bags for backpacking', 0.08, 2.0],
      ['down sleeping bag', 0.06, 3.2],
    ]),
    pg('/guides/how-to-clean-a-tent', 1.7, 6.2, 0.5, 24, [
      ['how to clean a tent', 0.2, -2.2],
      ['how to clean tent mildew', 0.08, 0.5],
      ['clean tent without damaging waterproofing', 0.05, 1.6],
    ]),
    pg('/guides/winter-camping-checklist', 1.5, 18.2, null, 19, [
      ['winter camping checklist', 0.1, -3.0],
      ['winter camping gear list', 0.06, 1.0],
    ]),
    pg('/guides/camping-stove-guide', 1.3, 14.0, -0.05, 22, [
      ['best camping stove', 0.09, 1.9],
      ['best backpacking stove', 0.07, 0.8],
    ]),
    pg('/products/trailhead-hiking-boots', 1.2, 9.9, 0.1, 15, [
      ['trailhead hiking boots', 0.2, -8.0, { m: 1.4 }],
      ['trailgear trailhead boots review', 0.05, -7.0, { m: 1.2 }],
    ]),
    pg('/guides/gore-tex-explained', 1.1, 15.8, -0.14, 17, [
      ['what is gore-tex', 0.1, 2.2],
      ['is gore-tex waterproof', 0.08, 1.4],
    ]),
    pg('/guides/best-hiking-socks', 1, 11.0, -0.42, 18, [
      ['best hiking socks', 0.1, 0.4, { pd: 3.4, cd: -0.45 }],
      ['merino vs synthetic hiking socks', 0.06, 1.2],
    ]),
    pg('/shipping-returns', 0.8, 4.2, 0.02, 9, [
      ['trailgear returns policy', 0.2, -3.0, { m: 1.3 }],
    ]),
    pg('/about', 0.5, 3.1, 0, 5, [['who owns trailgear', 0.1, -1.8, { m: 1.2 }]]),
  ],
  'bakery-notes.example': [
    pg('/recipes/no-knead-sourdough-bread', 14, 5.4, -0.22, 190, [
      ['no knead sourdough bread', 0.12, -1.6, { pd: 0.8, cd: -0.3 }],
      ['easy sourdough bread recipe', 0.09, 0.5, { pd: 0.9, cd: -0.2 }],
      ['sourdough bread recipe no knead', 0.08, -1.1, { pd: 0.4, cd: -0.15 }],
      ['no knead sourdough bread dutch oven', 0.06, -0.8, { pd: 0.3, cd: -0.1 }],
      ['sourdough for beginners', 0.07, 3.0, { pd: 1.6, cd: -0.35 }],
      ['sourdough bread recipe', 0.1, 3.0, { pd: 2.3, cd: -0.48 }],
      ['how long to bake sourdough bread', 0.04, 1.4],
    ]),
    pg('/recipes/overnight-cinnamon-rolls', 11, 7.9, -0.09, 170, [
      ['overnight cinnamon rolls', 0.12, -2.5],
      ['cinnamon rolls recipe', 0.1, 3.8, { pd: 1.4, cd: -0.22 }],
      ['make ahead cinnamon rolls', 0.08, -1.2],
      ['cinnamon rolls overnight refrigerator', 0.06, 0.4],
    ]),
    pg('/recipes/soft-cinnamon-rolls', 5, 11.2, -0.31, 96, [
      ['soft cinnamon rolls', 0.1, -2.0, { pd: 1.1, cd: -0.35 }],
      ['fluffy cinnamon rolls', 0.06, 0.6],
      ['cinnamon roll icing', 0.05, 1.8],
    ]),
    pg('/recipes/banana-bread-moist', 9, 6.8, -0.26, 150, [
      ['moist banana bread', 0.13, -2.1, { pd: 0.7, cd: -0.3 }],
      ['banana bread recipe', 0.1, 3.9, { pd: 1.5, cd: -0.35 }],
      ['banana bread with sour cream', 0.05, -1.1],
      ['how to make banana bread moist', 0.07, -0.3, { pd: 0.5, cd: -0.2 }],
      ['best banana bread', 0.05, 4.1, { pd: 2.2, cd: -0.5 }],
    ]),
    pg('/recipes/focaccia-with-rosemary', 7, 8.1, 0.12, 110, [
      ['rosemary focaccia', 0.14, -3.0],
      ['focaccia recipe', 0.08, 5.0],
      ['no knead focaccia', 0.06, -0.8],
      ['focaccia dimples', 0.04, 1.1],
    ]),
    pg('/recipes/chocolate-chip-cookies-brown-butter', 8, 9.4, -0.05, 130, [
      ['brown butter chocolate chip cookies', 0.15, -3.8],
      ['chewy chocolate chip cookies', 0.07, 3.2, { m: 0.5 }],
      ['chocolate chip cookies recipe', 0.09, 6.5, { m: 0.8 }],
      ['brown butter cookies', 0.06, -1.0],
    ]),
    pg('/recipes/sourdough-discard-pancakes', 4, 6, 0.18, 62, [
      ['sourdough discard pancakes', 0.18, -2.1],
      ['pancakes with sourdough discard', 0.07, 0.2],
    ]),
    pg('/recipes/lemon-blueberry-muffins', 3.5, 10.6, -0.12, 58, [
      ['lemon blueberry muffins', 0.14, -2.4],
      ['bakery style blueberry muffins', 0.05, 2.2],
    ]),
    pg('/recipes/easy-pizza-dough', 3.2, 12.2, 0.04, 48, [
      ['easy pizza dough', 0.12, -1.5],
      ['pizza dough without yeast proofing', 0.04, 3.8],
    ]),
    pg('/recipes/buttermilk-biscuits', 3, 9.8, 0.07, 44, [
      ['buttermilk biscuits', 0.14, -2.6],
      ['flaky buttermilk biscuits', 0.06, 0.5],
    ]),
    pg('/guides/baking-conversions-cups-to-grams', 3, 5.6, 0.03, 40, [
      ['cups to grams flour', 0.18, -1.2],
      ['baking conversion chart', 0.06, 2.8],
    ]),
    pg('/guides/how-to-feed-a-sourdough-starter', 2.8, 8.2, 0.14, 38, [
      ['how to feed sourdough starter', 0.14, -1.8],
      ['how often to feed sourdough starter', 0.06, 0.6],
    ]),
    pg('/guides/best-bread-flour', 2, 13.7, null, 26, [
      ['best bread flour for sourdough', 0.1, 0.9],
    ]),
    pg('/recipes/apple-galette', 1.8, 14.1, -0.4, 22, [['apple galette recipe', 0.1, -0.5]]),
    pg('/recipes/pumpkin-bread', 2.6, 7.9, 0.6, 33, [['pumpkin bread recipe', 0.14, -1.0]]),
    pg('/', 3.5, 4, 0.02, 41, [
      ['bakery notes', 0.12, -2.8, { m: 1.5 }],
      ['bakery notes recipes', 0.05, -2.0, { m: 1.4 }],
    ]),
    pg('/about', 0.5, 2.2, 0, 4),
    pg('/recipes', 1.5, 17, -0.05, 18, [['bread recipes for beginners', 0.05, -3.0]]),
  ],
  'fleetbook.example': [
    pg('/', 12, 8.9, 0.6, 96, [
      ['fleetbook', 0.2, -7.6, { m: 1.5 }],
      ['fleet maintenance software', 0.1, 7.0],
      ['vehicle maintenance tracking software', 0.06, 5.2],
      ['fleet service schedule app', 0.05, 4.1],
      ['small fleet maintenance software', 0.05, 3.0],
    ]),
    pg('/pricing', 6, 6.8, 0.9, 44, [
      ['fleetbook pricing', 0.2, -5.3, { m: 1.4 }],
      ['fleet maintenance software pricing', 0.08, 4.0],
    ]),
    pg('/features/maintenance-schedules', 7, 11.2, 0.5, 52, [
      ['preventive maintenance schedule for fleet vehicles', 0.1, 2.0],
      ['fleet maintenance scheduling software', 0.08, 1.4],
      ['vehicle service reminders software', 0.05, 3.0],
    ]),
    pg('/blog/preventive-maintenance-checklist-for-fleets', 10, 9.1, 0.7, 88, [
      ['fleet preventive maintenance checklist', 0.12, -1.8],
      ['vehicle maintenance checklist template', 0.09, 2.0],
      ['preventive maintenance checklist for trucks', 0.06, 0.6],
      ['fleet pm checklist', 0.04, -0.5],
    ]),
    pg('/blog/how-often-to-service-fleet-vehicles', 6, 10.5, 0.4, 56, [
      ['how often should fleet vehicles be serviced', 0.12, -0.6],
      ['fleet vehicle service intervals', 0.08, 1.3],
    ]),
    pg('/blog/fleet-maintenance-kpis', 4, 13, null, 30, [
      ['fleet maintenance kpis', 0.12, -1.0],
      ['fleet maintenance cost per mile', 0.06, 2.1],
    ]),
    pg('/blog/dvir-inspection-checklist', 5, 12.4, 1.1, 40, [
      ['dvir inspection checklist', 0.12, -2.0],
      ['driver vehicle inspection report template', 0.08, 1.8],
    ]),
    pg('/integrations/xero', 0.6, 11, -0.58, 6, [['fleet maintenance xero integration', 0.2, 0.4]]),
    pg('/integrations/quickbooks', 1.5, 14, 0.2, 10, [
      ['quickbooks fleet maintenance costs', 0.15, 0.6],
    ]),
    pg('/compare/fleetbook-vs-spreadsheets', 3, 9.6, 0.3, 28, [
      ['fleet maintenance spreadsheet vs software', 0.12, 0.9],
    ]),
    pg('/blog/fleet-maintenance-cost-calculator', 3.5, 7.9, 0.45, 32, [
      ['fleet maintenance cost calculator', 0.14, -1.2],
      ['vehicle maintenance cost per year', 0.06, 2.0],
    ]),
    pg('/features/inspections', 2.5, 12.9, 0.3, 24, [['digital vehicle inspection app', 0.1, 1.5]]),
    pg('/changelog', 0.6, 5, 0, 4),
    pg('/blog/telematics-vs-manual-mileage-logs', 1.8, 15.5, -0.1, 14, [
      ['telematics vs manual mileage log', 0.1, 0.8],
    ]),
  ],
  'cityrunners.example': [
    pg('/', 5, 7.2, 0.3, 14, [
      ['city runners', 0.2, -5.0, { m: 1.6 }],
      ['running club near me', 0.1, 6.0],
    ]),
    pg('/events/spring-10k-2027', 4, 9.5, null, 10, [['spring 10k 2027', 0.2, -3.0]]),
    pg('/routes/riverside-5k-loop', 3, 8.8, 0.1, 9, [['riverside 5k loop route', 0.2, -2.0]]),
    pg('/join', 1.5, 6.5, 0.2, 5, [['join a running club', 0.1, 4.0]]),
    pg('/blog/beginner-running-plan-5k', 2.5, 12.4, 0.5, 12, [
      ['beginner 5k running plan', 0.12, 1.8],
      ['couch to 5k for adults', 0.05, 3.1],
    ]),
    pg('/events', 1, 10.2, 0, 4),
  ],
};

const pageRows: ReturnType<typeof PageRow.parse>[] = [];
const queryRows: ReturnType<typeof QueryRow.parse>[] = [];
const calibration: string[] = [];

for (const s of SITES) {
  const spec = PAGES[s.domain] ?? [];
  const cur = summaryOf(s.domain).current;
  const prev = summaryOf(s.domain).previous;
  const totalW = sum(spec.map((p) => p.w));
  const imps = spec.map((p) => (p.w / totalW) * 0.86 * cur.impressions);
  const raw = spec.map((p, i) => (imps[i] ?? 0) * expCtr(p.pos));
  const g = (0.82 * cur.clicks) / sum(raw);
  calibration.push(`${s.domain}: ctr calibration x${g.toFixed(2)}, prev clicks ${prev.clicks}`);
  spec.forEach((p, i) => {
    const impressions = Math.round(imps[i] ?? 0);
    const clicks = Math.min(impressions, Math.round((raw[i] ?? 0) * g));
    pageRows.push({
      site: s.domain,
      path: p.path,
      clicks,
      impressions,
      ctr: impressions ? r4(clicks / impressions) : 0,
      position: p.pos,
      clicks_delta: p.d,
      queries: p.nq,
    });
    const rq = rng(seedOf(`${s.domain}${p.path}`));
    const rawQ = p.q.map(([, sh, off, o]) => {
      const qi = Math.round(impressions * sh);
      const qp = Math.max(1, r1(p.pos + off));
      return { qi, qp, raw: qi * expCtr(qp) * (o?.m ?? 1) };
    });
    const scale = rawQ.length
      ? Math.min(1, (0.9 * clicks) / Math.max(1, sum(rawQ.map((x) => x.raw))))
      : 1;
    p.q.forEach(([text, , , o], k) => {
      const q = rawQ[k];
      if (!q) return;
      const qc = Math.min(q.qi, Math.round(q.raw * scale));
      const cdAuto =
        p.d == null || rq() < 0.07 || qc === 0
          ? null
          : r4(Math.max(-0.9, Math.min(3, p.d + 0.35 * gauss(rq))));
      const cd = o && 'cd' in o ? (o.cd ?? null) : cdAuto;
      const pdAuto = cd == null ? null : r1(-(p.d ?? 0) * 1.5 + 0.5 * gauss(rq));
      queryRows.push({
        site: s.domain,
        query: text,
        clicks: qc,
        impressions: q.qi,
        ctr: q.qi ? r4(qc / q.qi) : 0,
        position: q.qp,
        position_delta: o && 'pd' in o ? (o.pd ?? null) : pdAuto,
        clicks_delta: cd,
        top_path: p.path,
      });
    });
  });
}

const pageOf = (site: string, path: string) => {
  const p = pageRows.find((x) => x.site === site && x.path === path);
  if (!p) throw new Error(`no page ${site}${path}`);
  return p;
};
const queryOf = (site: string, query: string) => {
  const q = queryRows.find((x) => x.site === site && x.query === query);
  if (!q) throw new Error(`no query ${site} ${query}`);
  return q;
};

const opportunities = SITES.flatMap((s) =>
  queryRows
    .filter(
      (q) =>
        q.site === s.domain &&
        q.position != null &&
        q.position >= 6.5 &&
        q.position <= 15 &&
        q.impressions >= 90,
    )
    .map((q) => ({ q, potential: Math.round(q.impressions * 0.11) - q.clicks }))
    .filter((x) => x.potential > 0)
    .sort((a, b) => b.potential - a.potential)
    .slice(0, 5)
    .map(({ q, potential }) => ({
      site: q.site,
      query: q.query,
      path: q.top_path,
      position: q.position ?? 10,
      impressions: q.impressions,
      clicks: q.clicks,
      potential_clicks: potential,
    })),
);

const TG = 'trailgear.example';
const BK = 'bakery-notes.example';
const FB = 'fleetbook.example';
const CR = 'cityrunners.example';
const CLAUDE = 'ag_claude_code';
const CURSOR = 'ag_cursor';
const CODEX = 'ag_codex';
const SHOWCASE = '/guides/how-to-choose-hiking-boots';

type Effect = {
  metric?: 'clicks' | 'ctr';
  outcome: Outcome;
  effect: number;
  window?: [number, number];
};
type ChangeSpec = {
  key: string;
  site: string;
  date: string;
  title: string;
  note?: string;
  paths: string[];
  source: 'manual' | 'agent' | 'page_watch' | 'import';
  commit?: string;
  by: string;
  v?: Effect;
};

const CHANGES: ChangeSpec[] = [
  {
    key: 'tg-boots-links',
    site: TG,
    date: '2026-11-15',
    title: 'Linked the hiking boots collection from 6 guides',
    note: 'Anchor text uses the guide topic, not "click here"',
    paths: ['/collections/hiking-boots'],
    source: 'agent',
    commit: 'a41c9e7',
    by: CLAUDE,
    v: { outcome: 'measuring', effect: 0.1, window: [0.02, 0.25] },
  },
  {
    key: 'tg-boots-h1',
    site: TG,
    date: '2026-11-12',
    title: 'New intro and H1 on the boot guide: fit first, waterproofing second',
    paths: [SHOWCASE],
    source: 'agent',
    commit: '7be2d10',
    by: CLAUDE,
    v: { outcome: 'measuring', effect: 0.2 },
  },
  {
    key: 'tg-sizing-title',
    site: TG,
    date: '2026-11-10',
    title:
      'auto: title “Hiking Boot Sizing: Find Your Fit | TrailGear” → “Hiking Boot Size Chart and Fit Guide | TrailGear”',
    paths: ['/guides/hiking-boot-sizing'],
    source: 'page_watch',
    by: 'system',
  },
  {
    key: 'tg-boots-desc',
    site: TG,
    date: '2026-11-09',
    title:
      'auto: description “Learn how to choose hiking boots for any trail.” → “Fit, support, waterproofing and sizing: how to choose hiking boots that last, with a size chart.”',
    paths: [SHOWCASE],
    source: 'page_watch',
    by: 'system',
  },
  {
    key: 'tg-daypack-title',
    site: TG,
    date: '2026-11-06',
    title: 'Rewrote the daypack guide title around “best daypack for hiking”',
    paths: ['/guides/best-daypack-for-hiking'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'measuring', effect: 0.07, window: [0.03, 0.12] },
  },
  {
    key: 'tg-tents-table',
    site: TG,
    date: '2026-11-03',
    title: 'Added a comparison table of 6 tents to the beginner tents guide',
    paths: ['/guides/best-tents-for-beginners'],
    source: 'agent',
    commit: 'c0d52f8',
    by: CURSOR,
    v: { outcome: 'inconclusive', effect: 0.1 },
  },
  {
    key: 'tg-boots-internal',
    site: TG,
    date: '2026-10-29',
    title: 'Internal links to the boot guide from 4 collection pages',
    paths: [SHOWCASE, '/collections/hiking-boots'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'no_effect', effect: 0 },
  },
  {
    key: 'tg-sitemap',
    site: TG,
    date: '2026-10-24',
    title: 'Sitemap resubmitted in Search Console after the collection restructure',
    paths: [],
    source: 'manual',
    by: 'me',
  },
  {
    key: 'tg-poles-title',
    site: TG,
    date: '2026-10-19',
    title: 'Rewrote the trekking pole length title: “Trekking Pole Length: Chart by Height”',
    paths: ['/guides/trekking-pole-length'],
    source: 'manual',
    by: 'me',
    v: { metric: 'ctr', outcome: 'helped', effect: 0.3 },
  },
  {
    key: 'tg-tents-faq',
    site: TG,
    date: '2026-10-12',
    title: 'Added FAQ schema to the tents collection',
    paths: ['/collections/tents'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'inconclusive', effect: 0.12 },
  },
  {
    key: 'tg-boots-chart',
    site: TG,
    date: '2026-10-08',
    title: 'Added a size chart and fit table to the boot guide',
    note: 'Table in grams and inches, with a width row for narrow, regular and wide',
    paths: [SHOWCASE],
    source: 'manual',
    by: 'me',
    v: { outcome: 'helped', effect: 0.28 },
  },
  {
    key: 'tg-backpacks-title',
    site: TG,
    date: '2026-10-02',
    title: 'Shortened the backpacks collection title to “Backpacks | TrailGear”',
    paths: ['/collections/backpacks'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'hurt', effect: -0.33 },
  },
  {
    key: 'tg-product-schema',
    site: TG,
    date: '2026-09-30',
    title: 'Product schema on all /products/ pages',
    paths: [
      '/products/summit-30-daypack',
      '/products/ridgeline-trekking-poles',
      '/products/alpine-2-tent',
    ],
    source: 'manual',
    by: 'me',
  },
  {
    key: 'tg-boots-intro',
    site: TG,
    date: '2026-09-28',
    title: 'Rewrote the boot guide intro',
    paths: [SHOWCASE],
    source: 'import',
    by: 'import:claude',
  },
  {
    key: 'bk-sourdough-links',
    site: BK,
    date: '2026-11-14',
    title: 'Added internal links from 5 bread recipes to the sourdough guide',
    paths: ['/recipes/no-knead-sourdough-bread'],
    source: 'agent',
    commit: 'f3a77b1',
    by: CODEX,
    v: { outcome: 'measuring', effect: 0.1 },
  },
  {
    key: 'bk-recipe-schema',
    site: BK,
    date: '2026-11-09',
    title: 'Recipe structured data (cook time, yield, ratings) on 12 posts',
    paths: ['/recipes/banana-bread-moist', '/recipes/focaccia-with-rosemary'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'measuring', effect: -0.05 },
  },
  {
    key: 'bk-cinnamon-title',
    site: BK,
    date: '2026-11-04',
    title: 'auto: title “Cinnamon Rolls” → “Overnight Cinnamon Rolls: Soft, Gooey, Make-Ahead”',
    paths: ['/recipes/overnight-cinnamon-rolls'],
    source: 'page_watch',
    by: 'system',
  },
  {
    key: 'bk-card-top',
    site: BK,
    date: '2026-10-17',
    title: 'Moved the recipe card above the story on the no-knead bread post',
    paths: ['/recipes/no-knead-sourdough-bread'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'helped', effect: 0.22 },
  },
  {
    key: 'bk-cinnamon-desc',
    site: BK,
    date: '2026-10-13',
    title: 'Rewrote the meta description of the cinnamon rolls post',
    paths: ['/recipes/overnight-cinnamon-rolls'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'no_effect', effect: 0 },
  },
  {
    key: 'bk-banana-merge',
    site: BK,
    date: '2026-09-29',
    title: 'Merged two banana bread posts into one',
    paths: ['/recipes/banana-bread-moist'],
    source: 'import',
    by: 'import:claude',
  },
  {
    key: 'fb-hero',
    site: FB,
    date: '2026-11-10',
    title: 'New homepage hero: “Service schedules for fleets of 5 to 50 vehicles”',
    paths: ['/'],
    source: 'agent',
    commit: 'b82d4e3',
    by: CURSOR,
    v: { outcome: 'measuring', effect: 0.15, window: [0.05, 0.3] },
  },
  {
    key: 'fb-quickbooks-index',
    site: FB,
    date: '2026-11-16',
    title: 'Requested indexing for /integrations/quickbooks in Search Console',
    paths: ['/integrations/quickbooks'],
    source: 'manual',
    by: 'me',
  },
  {
    key: 'fb-pricing-table',
    site: FB,
    date: '2026-10-21',
    title: 'Added a plan comparison table to the pricing page',
    paths: ['/pricing'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'helped', effect: 0.35 },
  },
  {
    key: 'fb-integrations',
    site: FB,
    date: '2026-10-07',
    title: 'Published integration pages for QuickBooks and Xero',
    paths: ['/integrations/quickbooks', '/integrations/xero'],
    source: 'manual',
    by: 'me',
  },
  {
    key: 'cr-calendar',
    site: CR,
    date: '2026-10-14',
    title: 'Added the 2027 race calendar to the home page',
    paths: ['/'],
    source: 'manual',
    by: 'me',
    v: { outcome: 'inconclusive', effect: 0.1 },
  },
  {
    key: 'cr-title',
    site: CR,
    date: '2026-11-05',
    title: 'auto: title “City Runners” → “City Runners: Group Runs, Races and Beginner Plans”',
    paths: ['/'],
    source: 'page_watch',
    by: 'system',
  },
];

function buildVerdict(c: ChangeSpec, v: Effect) {
  const metric = v.metric ?? 'clicks';
  const measuring = v.outcome === 'measuring';
  const day = measuring ? diffDays(c.date, END) : 14;
  const page = pageOf(c.site, c.paths[0] ?? '/');
  const base = Math.max(0.3, page.clicks / 28);
  for (let attempt = 0; attempt < 4000; attempt++) {
    const r = rng(seedOf(`${c.key}:${attempt}`));
    let before: number[];
    let after: number[];
    let expected: number[];
    let pct: number;
    let z: number;
    if (metric === 'clicks') {
      expected = Array.from({ length: day }, () =>
        r2(Math.max(0.05, base * (1 + 0.15 * gauss(r)))),
      );
      before = Array.from({ length: 14 }, () => poisson(r, base * (1 + 0.1 * gauss(r))));
      after = expected.map((e) => poisson(r, Math.max(0, e * (1 + v.effect))));
      const se = sum(expected);
      pct = r4(se ? (sum(after) - se) / se : 0);
      z = r2(se ? (sum(after) - se) / Math.sqrt(se) : 0);
    } else {
      const c0 = Math.max(0.005, page.ctr);
      expected = Array.from({ length: day }, () => r4(c0 * (1 + 0.08 * gauss(r))));
      before = Array.from({ length: 14 }, () => r4(c0 * (1 + 0.12 * gauss(r))));
      after = expected.map((e) => r4(e * (1 + v.effect) * (1 + 0.1 * gauss(r))));
      const d = after.map((a, i) => a - (expected[i] ?? 0));
      const sd = Math.sqrt(mean(d.map((x) => (x - mean(d)) ** 2)));
      pct = r4((mean(after) - mean(expected)) / mean(expected));
      z = r2(sd ? mean(d) / (sd / Math.sqrt(day)) : 0);
    }
    const low = sum(expected) < 20;
    const ok =
      v.outcome === 'helped'
        ? pct >= 0.12 && z >= 2
        : v.outcome === 'hurt'
          ? pct <= -0.12 && z <= -2
          : v.outcome === 'no_effect'
            ? Math.abs(pct) <= 0.2 && Math.abs(z) <= 1
            : v.outcome === 'inconclusive'
              ? (Math.abs(z) < 2 && Math.abs(pct) > 0.08) || low
              : (v.effect >= 0 ? pct >= 0 : pct <= 0) &&
                (!v.window || (pct >= v.window[0] && pct <= v.window[1]));
    if (!ok) continue;
    return {
      id: uuid(`verdict|${c.key}`),
      change_id: uuid(`change|${c.key}`),
      site: c.site,
      metric,
      window_days: 14,
      day,
      before,
      after,
      expected,
      pct,
      z,
      outcome: v.outcome,
      decided_at: measuring ? null : stamp(addDays(c.date, 15), '06:00'),
    };
  }
  throw new Error(`no verdict sample for ${c.key}`);
}

const changes = CHANGES.map((c) => ({
  id: uuid(`change|${c.key}`),
  site: c.site,
  date: c.date,
  title: c.title,
  note: c.note ?? null,
  paths: c.paths,
  source: c.source,
  commit: c.commit ?? null,
  created_by: c.by,
  verdict: c.v?.outcome ?? null,
}));
const verdicts = CHANGES.flatMap((c) => (c.v ? [buildVerdict(c, c.v)] : []));
const changeOf = (key: string) => {
  const c = changes.find((x) => x.id === uuid(`change|${key}`));
  if (!c) throw new Error(`no change ${key}`);
  return c;
};
const verdictOf = (key: string) => {
  const v = verdicts.find((x) => x.change_id === uuid(`change|${key}`));
  if (!v) throw new Error(`no verdict ${key}`);
  return v;
};

const rowsEv = (site: string, label: string, params: Record<string, unknown>): EvidenceRef => ({
  id: evidenceId(site, 'rows', params),
  kind: 'rows',
  label,
});
const pageEv = (site: string, path: string) =>
  rowsEv(site, `Page ${path}, 28 days`, { tool: 'get_pages', filter: path.toLowerCase() });
const queryEv = (site: string, query: string) =>
  rowsEv(site, `Query “${query}”, 28 days`, { tool: 'get_queries', filter: query });
const positionEv = (site: string, query: string): EvidenceRef => ({
  id: evidenceId(site, 'series', { metric: 'position', days: 90, query }),
  kind: 'series',
  label: 'Position, 90 days',
});
const changeEv = (site: string, key: string): EvidenceRef => {
  const c = changeOf(key);
  return {
    id: evidenceId(site, 'change', { id: c.id }),
    kind: 'change',
    label: `Change ${c.date}: ${c.title}`,
  };
};

type TL = { who: string; at: string; text: string };
type TaskIn = {
  id: string;
  site: string;
  title: string;
  why: string;
  status: 'new' | 'agent' | 'measuring' | 'done';
  kind: 'drop' | 'opportunity' | 'source' | 'index' | 'spend' | 'change';
  by: string;
  assignee: string | null;
  action?: string | null;
  facts: { label: string; value: string }[];
  evidence?: EvidenceRef[];
  change?: string;
  outcome?: Outcome | null;
  timeline: TL[];
  created: string;
  updated: string;
};
const task = (t: TaskIn) => ({
  id: t.id,
  site: t.site,
  title: t.title,
  why: t.why,
  status: t.status,
  kind: t.kind,
  created_by: t.by,
  assignee: t.assignee,
  action: t.action ?? null,
  facts: t.facts,
  evidence: t.evidence ?? [],
  change_id: t.change ? uuid(`change|${t.change}`) : null,
  outcome: t.outcome ?? null,
  timeline: t.timeline,
  created_at: t.created,
  updated_at: t.updated,
});

const agentName: Record<string, string> = {
  [CLAUDE]: 'Claude Code',
  [CURSOR]: 'Cursor',
  [CODEX]: 'Codex',
};

function changeTask(
  id: string,
  key: string,
  o: {
    by: string;
    assignee: string;
    kind?: TaskIn['kind'];
    pre?: TL[];
    shipNote?: string;
  },
) {
  const c = changeOf(key);
  const v = verdictOf(key);
  const metric = v.metric === 'ctr' ? 'CTR' : 'Clicks';
  const path = c.paths[0] ?? '';
  const agentShip = o.assignee.startsWith('ag_');
  const shipped: TL = {
    who: agentShip ? o.assignee : 'me',
    at: stamp(c.date, agentShip ? '13:40' : '07:00'),
    text: agentShip
      ? `Shipped ${c.commit ?? 'the change'} to ${path}. ${o.shipNote ?? ''}`.trim()
      : `Shipped to ${path}.`,
  };
  const measuring = v.outcome === 'measuring';
  const verdictWord = v.outcome === 'no_effect' ? 'no effect' : v.outcome;
  const done: TL[] = measuring
    ? []
    : [
        {
          who: 'system',
          at: v.decided_at ?? stamp(END),
          text: `Verdict: ${verdictWord}. ${metric} ${pctText(v.pct)} against expected.`,
        },
      ];
  const why = measuring
    ? `${metric} ${pctText(v.pct)} vs expected so far, day ${v.day} of ${v.window_days}.`
    : v.outcome === 'inconclusive'
      ? `Not enough signal: ${sum(v.before)} ${metric === 'CTR' ? 'CTR points' : 'clicks'} before, ${sum(v.after)} after, z ${v.z}.`
      : v.outcome === 'no_effect'
        ? `No clear effect: ${metric.toLowerCase()} ${pctText(v.pct)} vs expected, z ${v.z}.`
        : `${metric} ${pctText(v.pct)} vs expected, z ${v.z}. The change is still live.`;
  const timeline = [...(o.pre ?? []), shipped, ...done];
  return task({
    id,
    site: c.site,
    title: c.title,
    why,
    status: measuring ? 'measuring' : 'done',
    kind: o.kind ?? 'change',
    by: o.by,
    assignee: o.assignee,
    facts: [
      { label: 'Change', value: c.title },
      { label: 'Shipped', value: c.date },
      { label: 'Pages', value: c.paths.join(', ') },
    ],
    evidence: o.kind === 'opportunity' ? [pageEv(c.site, path)] : [],
    change: key,
    outcome: measuring ? null : v.outcome,
    timeline,
    created: timeline[0]?.at ?? stamp(c.date),
    updated: v.decided_at ?? stamp(END),
  });
}

const found = (date: string, text: string): TL => ({ who: 'system', at: stamp(date), text });
const handed = (date: string, agent: string): TL => ({
  who: 'me',
  at: stamp(date, '09:12'),
  text: `Handed to ${agentName[agent]}.`,
});
const note = (who: string, date: string, hm: string, text: string): TL => ({
  who,
  at: stamp(date, hm),
  text,
});

const wide = queryOf(TG, 'hiking boots for wide feet');
const wideGain = Math.round((Math.round(wide.impressions * 0.11) - wide.clicks) / 4);
const stove = pageOf(TG, '/guides/camping-stove-guide');
const socks = pageOf(TG, '/guides/best-hiking-socks');
const cookies = pageOf(BK, '/recipes/chocolate-chip-cookies-brown-butter');
const banana = pageOf(BK, '/recipes/banana-bread-moist');
const xero = pageOf(FB, '/integrations/xero');
const cinnamon = queryOf(BK, 'cinnamon rolls recipe');
const hardshell = queryOf(TG, 'hardshell vs rain jacket');
const backpacks = pageOf(TG, '/collections/backpacks');
const ultra = pageOf(TG, '/guides/ultralight-backpacking-gear-list');
const hurtBackpacks = verdictOf('tg-backpacks-title');
const perWeek = (n: number) => Math.max(1, Math.round(n / 4));
const pos1 = (n: number | null) => (n ?? 0).toFixed(1);

const tasks = [
  changeTask('T-2', 'tg-backpacks-title', { by: 'me', assignee: 'me' }),
  changeTask('T-3', 'bk-card-top', { by: 'me', assignee: 'me' }),
  changeTask('T-4', 'cr-calendar', { by: 'me', assignee: 'me' }),
  changeTask('T-5', 'tg-tents-faq', { by: 'me', assignee: 'me' }),
  changeTask('T-6', 'tg-poles-title', { by: 'me', assignee: 'me' }),
  changeTask('T-7', 'tg-boots-chart', { by: 'me', assignee: 'me' }),
  changeTask('T-8', 'bk-cinnamon-desc', { by: 'me', assignee: 'me' }),
  changeTask('T-9', 'tg-tents-table', {
    by: 'system',
    assignee: CURSOR,
    kind: 'opportunity',
    pre: [
      found('2026-10-30', 'Found on page 2 with steady impressions.'),
      handed('2026-11-02', CURSOR),
      note(
        CURSOR,
        '2026-11-02',
        '09:20',
        'Read 2 evidence items. Drafting a comparison table of 6 tents.',
      ),
    ],
  }),
  changeTask('T-10', 'fb-pricing-table', { by: 'me', assignee: 'me' }),
  task({
    id: 'T-12',
    site: TG,
    title: '“hiking boots for wide feet” to page 1',
    why: `Position ${pos1(wide.position)}, ${num(wide.impressions)} impressions in 28 days. One step from page 1. CTR ${share(wide.ctr)}; with a snippet that wins a top-3 spot it adds about ${wideGain} clicks a week.`,
    status: 'new',
    kind: 'opportunity',
    by: 'system',
    assignee: null,
    action: 'Hand to agent',
    facts: [
      { label: 'Query', value: wide.query },
      { label: 'Page', value: SHOWCASE },
      { label: 'Position', value: pos1(wide.position) },
      { label: 'CTR', value: share(wide.ctr) },
    ],
    evidence: [queryEv(TG, wide.query), positionEv(TG, wide.query), changeEv(TG, 'tg-boots-chart')],
    timeline: [
      found('2026-11-17', 'Found on page 2 with steady impressions.'),
      note(
        CLAUDE,
        '2026-11-19',
        '16:10',
        'Checked the results for “hiking boots for wide feet”: 7 of 10 titles say “wide”, ours does not.',
      ),
      note(
        CLAUDE,
        '2026-11-19',
        '16:12',
        'Proposed a “Wide fit” section under the size chart and “wide feet” in the H1. Waiting for you to hand it over.',
      ),
    ],
    created: stamp('2026-11-17'),
    updated: stamp('2026-11-19', '16:12'),
  }),
  task({
    id: 'T-14',
    site: TG,
    title: 'Create /guides/how-to-break-in-hiking-boots',
    why: '3 queries, 4,500 searches a month (keyword_metrics), no impressions yet and no page about them.',
    status: 'new',
    kind: 'opportunity',
    by: 'system',
    assignee: null,
    action: 'Hand to agent',
    facts: [
      { label: 'New page', value: '/guides/how-to-break-in-hiking-boots' },
      { label: 'Lands on', value: SHOWCASE },
      {
        label: 'Queries',
        value:
          'how to break in hiking boots (2,900/mo); break in hiking boots fast (880/mo); how long to break in hiking boots (720/mo)',
      },
      { label: 'Searches a month', value: '4,500' },
      { label: 'Demand source', value: 'market' },
    ],
    evidence: [pageEv(TG, SHOWCASE)],
    timeline: [found('2026-11-18', 'Found in the site data.')],
    created: stamp('2026-11-18'),
    updated: stamp('2026-11-18'),
  }),
  task({
    id: 'T-15',
    site: BK,
    title: 'Pick one page for "cinnamon rolls recipe"',
    why: '2 pages take turns ranking for "cinnamon rolls recipe": the leading page changed 5 times in 28 days, so Google splits the clicks. Merge them, or make one the clear target with internal links and a canonical.',
    status: 'new',
    kind: 'opportunity',
    by: 'system',
    assignee: null,
    action: 'Hand to agent',
    facts: [
      { label: 'Query', value: cinnamon.query },
      {
        label: 'Pages',
        value: `/recipes/overnight-cinnamon-rolls (${num(cinnamon.impressions)} impr.), /recipes/soft-cinnamon-rolls (${num(cinnamon.impressions * 0.62)} impr.)`,
      },
      { label: 'Impressions, 28 days', value: num(cinnamon.impressions * 1.62) },
    ],
    evidence: [
      pageEv(BK, '/recipes/overnight-cinnamon-rolls'),
      pageEv(BK, '/recipes/soft-cinnamon-rolls'),
    ],
    timeline: [found('2026-11-18', 'Found in the site data.')],
    created: stamp('2026-11-18'),
    updated: stamp('2026-11-18'),
  }),
  task({
    id: 'T-16',
    site: BK,
    title: `Rewrite the title and description of ${cookies.path}`,
    why: `Position ${pos1(cookies.position)}, CTR ${share(cookies.ctr)} against ${share(expCtr(cookies.position ?? 9))} expected there. A snippet that earns it adds about ${perWeek(cookies.impressions * (expCtr(cookies.position ?? 9) - cookies.ctr))} clicks a week.`,
    status: 'new',
    kind: 'opportunity',
    by: 'system',
    assignee: null,
    action: 'Hand to agent',
    facts: [
      { label: 'Page', value: cookies.path },
      { label: 'Clicks, 28 days', value: num(cookies.clicks) },
      { label: 'Position', value: pos1(cookies.position) },
      { label: 'CTR', value: share(cookies.ctr) },
    ],
    evidence: [pageEv(BK, cookies.path)],
    timeline: [found('2026-11-17', 'Found in the site data.')],
    created: stamp('2026-11-17'),
    updated: stamp('2026-11-17'),
  }),
  task({
    id: 'T-18',
    site: TG,
    title: 'Approve $0.39 of keyword research',
    why: 'keyword_metrics on 150 keywords would cost about $0.39, over the $0.25 per-call limit. Nothing was spent.',
    status: 'new',
    kind: 'spend',
    by: CLAUDE,
    assignee: null,
    action: 'Review and approve',
    facts: [
      { label: 'Tool', value: 'keyword_metrics' },
      { label: 'Keywords', value: '150' },
      { label: 'Estimate', value: '$0.39' },
      { label: 'Per-call limit', value: '$0.25' },
    ],
    timeline: [
      note(
        CLAUDE,
        '2026-11-19',
        '16:12',
        'Asked for keyword_metrics on 150 boot and daypack keywords: estimate $0.39, held for approval.',
      ),
      note('system', '2026-11-19', '16:12', 'Held: over the per-call limit of $0.25.'),
    ],
    created: stamp('2026-11-19', '16:12'),
    updated: stamp('2026-11-19', '16:12'),
  }),
  task({
    id: 'T-19',
    site: TG,
    title: `Link to ${ultra.path} from 3 pages`,
    why: `${ultra.path} is live and no page links to it yet. These pages get impressions for its queries; a link from each helps Google find the new page and see what it is about.`,
    status: 'agent',
    kind: 'opportunity',
    by: 'system',
    assignee: CURSOR,
    facts: [
      { label: 'New page', value: ultra.path },
      {
        label: 'Donors',
        value:
          '/guides/how-to-pack-a-backpack, /collections/backpacks, /guides/winter-camping-checklist',
      },
      { label: 'Links needed', value: '3' },
    ],
    evidence: [pageEv(TG, ultra.path), pageEv(TG, '/guides/how-to-pack-a-backpack')],
    timeline: [
      found('2026-11-16', 'Found in the site data.'),
      handed('2026-11-19', CURSOR),
      note(
        CURSOR,
        '2026-11-20',
        '06:50',
        'Read 2 evidence items. Opening the three donor pages to add links.',
      ),
    ],
    created: stamp('2026-11-16'),
    updated: stamp('2026-11-20', '06:50'),
  }),
  task({
    id: 'T-21',
    site: TG,
    title: `Lift ${stove.path} to page 1`,
    why: `Position ${pos1(stove.position)}, ${num(stove.impressions)} impressions in 28 days. At position 3 it gets about ${perWeek(stove.impressions * 0.08)} more clicks a week.`,
    status: 'agent',
    kind: 'opportunity',
    by: 'system',
    assignee: CLAUDE,
    facts: [
      { label: 'Page', value: stove.path },
      { label: 'Clicks, 28 days', value: num(stove.clicks) },
      { label: 'Position', value: pos1(stove.position) },
      { label: 'Impressions, 28 days', value: num(stove.impressions) },
    ],
    evidence: [pageEv(TG, stove.path), positionEv(TG, 'best camping stove')],
    timeline: [
      found('2026-11-16', 'Found in the site data.'),
      handed('2026-11-20', CLAUDE),
      note(
        CLAUDE,
        '2026-11-20',
        '07:05',
        'Read 2 evidence items. Comparing the page against the top 3 results before editing.',
      ),
    ],
    created: stamp('2026-11-16'),
    updated: stamp('2026-11-20', '07:05'),
  }),
  task({
    id: 'T-23',
    site: FB,
    title: "Get /integrations/xero back into Google's index",
    why: `URL Inspection on 2026-11-16: Crawled, currently not indexed. ${num(xero.clicks)} clicks in the last 28 days are at stake.`,
    status: 'new',
    kind: 'index',
    by: 'system',
    assignee: null,
    action: 'Hand to agent',
    facts: [
      { label: 'Page', value: '/integrations/xero' },
      { label: 'Coverage', value: 'Crawled, currently not indexed' },
      { label: 'Clicks, 28 days', value: num(xero.clicks) },
    ],
    evidence: [pageEv(FB, '/integrations/xero')],
    timeline: [found('2026-11-16', 'URL Inspection: crawled, currently not indexed.')],
    created: stamp('2026-11-16'),
    updated: stamp('2026-11-16'),
  }),
  task({
    id: 'T-24',
    site: TG,
    title: `Put "${hardshell.query}" in the title of /guides/waterproof-vs-water-resistant-jackets`,
    why: `"${hardshell.query}" brings 8.0% of the page's impressions and neither its title nor H1 has the query's words, so a title that does should earn about ${perWeek(hardshell.impressions * 0.05)} more clicks a week.`,
    status: 'new',
    kind: 'opportunity',
    by: 'system',
    assignee: null,
    action: 'Hand to agent',
    facts: [
      { label: 'Query', value: hardshell.query },
      { label: 'Share of impressions', value: '8.0%' },
      { label: 'Position', value: pos1(hardshell.position) },
      { label: 'Clicks', value: num(hardshell.clicks) },
      {
        label: 'Current title',
        value: 'Waterproof vs Water-Resistant Jackets: What the Ratings Mean | TrailGear',
      },
      {
        label: 'Proposed title',
        value:
          'Hardshell vs Rain Jacket vs Water-Resistant: Which to Buy | TrailGear (62 chars, ~540 px)',
      },
    ],
    evidence: [
      queryEv(TG, hardshell.query),
      pageEv(TG, '/guides/waterproof-vs-water-resistant-jackets'),
    ],
    timeline: [found('2026-11-18', 'Found in the site data.')],
    created: stamp('2026-11-18'),
    updated: stamp('2026-11-18'),
  }),
  task({
    id: 'T-25',
    site: TG,
    title: 'Revert “Shortened the backpacks collection title to “Backpacks | TrailGear””',
    why: `The change on 2026-10-02 hurt clicks: ${pctText(hurtBackpacks.pct)} against expected. Undo it or try another version.`,
    status: 'new',
    kind: 'change',
    by: 'system',
    assignee: null,
    action: 'Hand to agent',
    facts: [
      { label: 'Page', value: backpacks.path },
      { label: 'Change', value: changeOf('tg-backpacks-title').id },
    ],
    evidence: [pageEv(TG, backpacks.path), changeEv(TG, 'tg-backpacks-title')],
    timeline: [found('2026-10-17', 'Verdict hurt: the change is still live.')],
    created: stamp('2026-10-17'),
    updated: stamp('2026-11-17'),
  }),
  task({
    id: 'T-26',
    site: TG,
    title: `Win back clicks on ${socks.path}`,
    why: `Clicks −42% against the previous 28 days. About ${perWeek(socks.clicks * 0.72)} clicks a week lost.`,
    status: 'new',
    kind: 'drop',
    by: 'system',
    assignee: null,
    action: 'Hand to agent',
    facts: [
      { label: 'Page', value: socks.path },
      { label: 'Clicks, 28 days', value: num(socks.clicks) },
      { label: 'Position', value: pos1(socks.position) },
      { label: 'Clicks, previous 28 days', value: num(socks.clicks / 0.58) },
    ],
    evidence: [pageEv(TG, socks.path), positionEv(TG, 'best hiking socks')],
    timeline: [found('2026-11-17', 'Clicks fell below 70% of the previous window.')],
    created: stamp('2026-11-17'),
    updated: stamp('2026-11-17'),
  }),
  task({
    id: 'T-28',
    site: BK,
    title: `Win back clicks on ${banana.path}`,
    why: `Clicks −26% against the previous 28 days. About ${perWeek(banana.clicks * 0.35)} clicks a week lost.`,
    status: 'agent',
    kind: 'drop',
    by: 'system',
    assignee: CODEX,
    facts: [
      { label: 'Page', value: banana.path },
      { label: 'Clicks, 28 days', value: num(banana.clicks) },
      { label: 'Position', value: pos1(banana.position) },
      { label: 'Clicks, previous 28 days', value: num(banana.clicks / 0.74) },
    ],
    evidence: [pageEv(BK, banana.path), positionEv(BK, 'banana bread recipe')],
    timeline: [
      found('2026-11-17', 'Clicks fell below 70% of the previous window.'),
      handed('2026-11-20', CODEX),
      note(
        CODEX,
        '2026-11-20',
        '06:45',
        'Read 2 evidence items. “banana bread recipe” slipped from 6.4 to 10.7 after Nov 10; comparing with the pages that moved up.',
      ),
    ],
    created: stamp('2026-11-17'),
    updated: stamp('2026-11-20', '06:45'),
  }),
  changeTask('T-30', 'tg-daypack-title', { by: 'me', assignee: 'me' }),
  changeTask('T-31', 'tg-boots-h1', {
    by: 'system',
    assignee: CLAUDE,
    kind: 'opportunity',
    pre: [
      found('2026-11-09', 'Found on page 2 with steady impressions.'),
      handed('2026-11-12', CLAUDE),
      note(
        CLAUDE,
        '2026-11-12',
        '13:05',
        'Read 3 evidence items. Rewriting the intro and H1 to lead with fit.',
      ),
    ],
  }),
  changeTask('T-32', 'bk-sourdough-links', {
    by: 'system',
    assignee: CODEX,
    kind: 'opportunity',
    pre: [
      found('2026-11-11', 'Clicks fell below 70% of the previous window.'),
      handed('2026-11-14', CODEX),
      note(
        CODEX,
        '2026-11-14',
        '10:02',
        'Read 2 evidence items. Adding contextual links from the other bread recipes.',
      ),
    ],
  }),
  changeTask('T-33', 'fb-hero', {
    by: 'system',
    assignee: CURSOR,
    kind: 'opportunity',
    pre: [
      found('2026-11-06', 'Found in the site data.'),
      handed('2026-11-10', CURSOR),
      note(
        CURSOR,
        '2026-11-10',
        '11:48',
        'Read 2 evidence items. Rewriting the hero around fleet size.',
      ),
    ],
  }),
  changeTask('T-35', 'bk-recipe-schema', { by: 'me', assignee: 'me' }),
  changeTask('T-36', 'tg-boots-links', {
    by: 'system',
    assignee: CLAUDE,
    kind: 'opportunity',
    pre: [
      found('2026-11-13', 'Found in the site data.'),
      handed('2026-11-15', CLAUDE),
      note(
        CLAUDE,
        '2026-11-15',
        '13:10',
        'Read 2 evidence items. Adding links from 6 guides to the collection.',
      ),
    ],
  }),
].sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)));

const verdictAlerts = CHANGES.flatMap((c) => {
  const v = c.v && c.v.outcome !== 'measuring' ? verdictOf(c.key) : null;
  if (!v?.decided_at || v.decided_at < '2026-11-01') return [];
  const word = v.outcome === 'no_effect' ? 'no effect' : v.outcome;
  return [
    {
      id: uuid(`alert|verdict|${c.key}`),
      site: c.site,
      kind: 'other' as const,
      metric: null,
      z: null,
      detail: `Verdict ${word}: ${c.site}${c.paths[0] ?? ''} “${c.title}” (${c.date}), 14 days, ${v.metric === 'ctr' ? 'CTR' : 'clicks'} ${pctText(v.pct)} against expected`,
      cause: null,
      sent_at: v.decided_at,
    },
  ];
});
const bkCur = summaryOf(BK);
const alerts = [
  {
    id: uuid('alert|bk-position'),
    site: BK,
    kind: 'drop' as const,
    metric: 'position' as const,
    z: null,
    detail: `${BK} “sourdough bread recipe”: position 6.1 → 8.4`,
    cause:
      'A Google core update has been rolling out since Nov 10; other bread queries moved the same way',
    sent_at: '2026-11-14T03:11:29.330Z',
  },
  {
    id: uuid('alert|bk-clicks'),
    site: BK,
    kind: 'drop' as const,
    metric: 'clicks' as const,
    z: -3.2,
    detail: `${BK}: clicks ${num(bkCur.current.clicks)} vs ${num(bkCur.previous.clicks)} in the previous 28 days (${pctText(bkCur.current.clicks / bkCur.previous.clicks - 1)})`,
    cause: 'Core update from Nov 10; the recipes pages lost 1 to 2 positions on average',
    sent_at: '2026-11-18T03:10:12.114Z',
  },
  {
    id: uuid('alert|tg-spike'),
    site: TG,
    kind: 'spike' as const,
    metric: 'impressions' as const,
    z: 3.4,
    detail: `${TG}: impressions +32% on Nov 12–14, mostly ${SHOWCASE}`,
    cause: 'First cold weekend of the season: boot and layering queries rose across the guides',
    sent_at: '2026-11-15T03:09:48.771Z',
  },
  {
    id: uuid('alert|tg-backpacks'),
    site: TG,
    kind: 'drop' as const,
    metric: 'clicks' as const,
    z: -2.6,
    detail: `${TG}/collections/backpacks: clicks ${pctText(backpacks.clicks_delta ?? 0)} against the previous 28 days`,
    cause: 'The title was shortened on Oct 2 (see T-25)',
    sent_at: '2026-11-11T03:08:55.402Z',
  },
  {
    id: uuid('alert|tg-socks'),
    site: TG,
    kind: 'drop' as const,
    metric: 'position' as const,
    z: null,
    detail: `${TG} “best hiking socks”: position 8.2 → 11.6`,
    cause: null,
    sent_at: '2026-11-16T03:10:03.215Z',
  },
  {
    id: uuid('alert|cr-bing'),
    site: CR,
    kind: 'source_broken' as const,
    metric: null,
    z: null,
    detail:
      'Bing Webmaster: the API key was rejected (401). Search Console and the other sources keep collecting.',
    cause: null,
    sent_at: '2026-11-09T03:07:41.620Z',
  },
  {
    id: uuid('alert|fb-index'),
    site: FB,
    kind: 'index' as const,
    metric: null,
    z: null,
    detail: `${FB}/integrations/xero: Crawled, currently not indexed (checked by URL Inspection)`,
    cause: null,
    sent_at: '2026-11-16T03:12:20.508Z',
  },
  ...verdictAlerts,
].sort((a, b) => b.sent_at.localeCompare(a.sent_at));

type Bot = [bot: string, category: 'user' | 'index' | 'training', requests: number];
function aiRow(
  site: string,
  path: string,
  delta: number | null,
  by: [string, number][],
  bots: Bot[],
) {
  const cat = (c: Bot[1]) => sum(bots.filter((b) => b[1] === c).map((b) => b[2]));
  return {
    site,
    path,
    ai_referrals: {
      sessions: sum(by.map((b) => b[1])),
      sessions_delta: delta,
      by_assistant: by.map(([assistant, sessions]) => ({ assistant, sessions })),
    },
    ai_crawlers: {
      requests: sum(bots.map((b) => b[2])),
      for_users: cat('user'),
      for_search: cat('index'),
      for_training: cat('training'),
      by_bot: bots.map(([bot, category, requests]) => ({ bot, category, requests })),
    },
  };
}
const pageAi = [
  aiRow(
    TG,
    SHOWCASE,
    0.64,
    [
      ['ChatGPT', 22],
      ['Perplexity', 9],
      ['Gemini', 6],
      ['Claude', 4],
    ],
    [
      ['GPTBot', 'training', 88],
      ['ChatGPT-User', 'user', 61],
      ['OAI-SearchBot', 'index', 39],
      ['ClaudeBot', 'training', 41],
      ['Claude-User', 'user', 18],
      ['PerplexityBot', 'index', 22],
      ['Perplexity-User', 'user', 15],
      ['Amazonbot', 'training', 19],
    ],
  ),
  aiRow(
    TG,
    '/',
    0.12,
    [
      ['ChatGPT', 9],
      ['Perplexity', 3],
      ['Gemini', 2],
    ],
    [
      ['GPTBot', 'training', 52],
      ['OAI-SearchBot', 'index', 24],
      ['ClaudeBot', 'training', 21],
      ['PerplexityBot', 'index', 11],
    ],
  ),
  aiRow(
    TG,
    '/guides/best-daypack-for-hiking',
    0.27,
    [
      ['ChatGPT', 12],
      ['Perplexity', 5],
      ['Claude', 2],
    ],
    [
      ['GPTBot', 'training', 34],
      ['ChatGPT-User', 'user', 27],
      ['OAI-SearchBot', 'index', 16],
      ['PerplexityBot', 'index', 9],
      ['Perplexity-User', 'user', 6],
    ],
  ),
  aiRow(
    TG,
    '/guides/sleeping-bag-temperature-ratings',
    -0.22,
    [
      ['ChatGPT', 5],
      ['Gemini', 2],
    ],
    [
      ['GPTBot', 'training', 19],
      ['ChatGPT-User', 'user', 8],
      ['ClaudeBot', 'training', 12],
    ],
  ),
];

const AGENTS = [
  {
    id: CLAUDE,
    name: 'Claude Code',
    kind: 'claude' as const,
    sites: [] as string[],
    rights: { read: true, tasks: true, build: true },
    connected: '2026-10-02T09:12:00.000Z',
  },
  {
    id: CURSOR,
    name: 'Cursor',
    kind: 'cursor' as const,
    sites: [TG, FB],
    rights: { read: true, tasks: true, build: false },
    connected: '2026-10-20T11:30:00.000Z',
  },
  {
    id: CODEX,
    name: 'Codex',
    kind: 'codex' as const,
    sites: [BK, TG],
    rights: { read: true, tasks: true, build: false },
    connected: '2026-11-03T08:45:00.000Z',
  },
];

type Call = [
  client: string,
  tool: string,
  site: string | null,
  summary: string,
  tokens: number,
  cost: number,
  at: string,
  error?: ToolCall['error'],
];
const CALLS: Call[] = [
  [CLAUDE, 'setup_status', null, 'Workspace Demo, 3 rights', 120, 0, '2026-10-02T09:12:00.000Z'],
  [
    CLAUDE,
    'list_sites',
    null,
    '4 sites, default trailgear.example',
    740,
    0,
    '2026-10-02T09:13:00.000Z',
  ],
  [CURSOR, 'setup_status', null, '2 sites, read and tasks', 130, 0, '2026-10-20T11:30:00.000Z'],
  [
    CLAUDE,
    'serp_snapshot',
    TG,
    'SERP for “best daypack for hiking”, top 10',
    5100,
    0.004,
    '2026-10-28T15:02:00.000Z',
  ],
  [
    CLAUDE,
    'keyword_metrics',
    TG,
    '20 keywords, search volume and CPC',
    2300,
    0.052,
    '2026-10-28T15:04:00.000Z',
  ],
  [
    CODEX,
    'get_site_context',
    BK,
    'Product, audience and money pages',
    640,
    0,
    '2026-11-03T08:47:00.000Z',
  ],
  [CLAUDE, 'get_queries', BK, 'Top 40 queries, 28 days', 3380, 0, '2026-11-09T09:30:00.000Z'],
  [CURSOR, 'update_task', FB, 'Claimed T-33', 210, 0, '2026-11-10T11:41:00.000Z'],
  [CURSOR, 'ship_task', FB, 'Shipped T-33 to /', 480, 0, '2026-11-10T14:20:00.000Z'],
  [CLAUDE, 'update_task', TG, 'Claimed T-31', 220, 0, '2026-11-12T13:01:00.000Z'],
  [CLAUDE, 'ship_task', TG, `Shipped T-31 to ${SHOWCASE}`, 510, 0, '2026-11-12T13:40:00.000Z'],
  [
    CODEX,
    'ship_task',
    BK,
    'Shipped T-32 to /recipes/no-knead-sourdough-bread',
    470,
    0,
    '2026-11-14T10:35:00.000Z',
  ],
  [
    CLAUDE,
    'log_change',
    TG,
    'Logged change on /collections/hiking-boots',
    480,
    0,
    '2026-11-15T13:22:00.000Z',
  ],
  [
    CURSOR,
    'get_page',
    BK,
    'Not in this client’s sites',
    210,
    0,
    '2026-11-16T16:39:00.000Z',
    'forbidden_site',
  ],
  [
    CLAUDE,
    'list_opportunities',
    null,
    '9 open opportunities, top: “hiking boots for wide feet”',
    1450,
    0,
    '2026-11-18T08:15:00.000Z',
  ],
  [CURSOR, 'get_summary', TG, 'Clicks 28 days vs previous 28', 620, 0, '2026-11-18T16:40:00.000Z'],
  [
    CLAUDE,
    'get_evidence',
    TG,
    'Read 3 evidence items for T-12',
    1840,
    0,
    '2026-11-19T16:08:00.000Z',
  ],
  [
    CLAUDE,
    'serp_snapshot',
    TG,
    'SERP for “hiking boots for wide feet”, top 10',
    5400,
    0.004,
    '2026-11-19T16:10:00.000Z',
  ],
  [
    CLAUDE,
    'keyword_metrics',
    TG,
    'Estimate: $0.39 over the per-call limit',
    300,
    0,
    '2026-11-19T16:12:00.000Z',
    'held_for_approval',
  ],
  [CURSOR, 'update_task', TG, 'Claimed T-19', 210, 0, '2026-11-19T18:20:00.000Z'],
  [
    CODEX,
    'get_page',
    BK,
    '/recipes/banana-bread-moist, 28 days',
    1220,
    0,
    '2026-11-20T06:45:00.000Z',
  ],
  [CODEX, 'update_task', BK, 'Claimed T-28', 200, 0, '2026-11-20T06:48:00.000Z'],
  [CLAUDE, 'get_queries', TG, 'Top 40 queries, 28 days', 3120, 0, '2026-11-20T07:03:00.000Z'],
  [
    CLAUDE,
    'serp_snapshot',
    TG,
    'SERP for “best camping stove”, top 10',
    5200,
    0.004,
    '2026-11-20T07:02:00.000Z',
  ],
  [CLAUDE, 'update_task', TG, 'Claimed T-21', 220, 0, '2026-11-20T07:04:00.000Z'],
];
const toolCalls = [...CALLS]
  .sort((a, b) => a[6].localeCompare(b[6]))
  .map(([client_id, tool, site, summary, tokens, cost_usd, at, error], i) => ({
    id: `call_${String(i + 1).padStart(3, '0')}`,
    client_id,
    tool,
    site,
    summary,
    tokens,
    cost_usd,
    error: error ?? null,
    at,
  }))
  .reverse();
const agents = AGENTS.map((a) => ({
  id: a.id,
  name: a.name,
  kind: a.kind,
  sites: a.sites,
  rights: a.rights,
  status: 'active' as const,
  last_call_at: toolCalls.find((c) => c.client_id === a.id)?.at ?? null,
  connected_at: a.connected,
}));

const spendDays = Array.from({ length: 30 }, (_, i) => addDays(TODAY, i - 29));
const budget = {
  per_call_limit_usd: 0.25,
  per_day_limit_usd: 2,
  spent_today_usd:
    Math.round(sum(toolCalls.filter((c) => c.at.startsWith(TODAY)).map((c) => c.cost_usd)) * 1000) /
    1000,
  spend_30d: spendDays.map((date) => ({
    date,
    usd:
      Math.round(
        sum(toolCalls.filter((c) => c.at.startsWith(date)).map((c) => c.cost_usd)) * 1000,
      ) / 1000,
  })),
};

const gscProperties = SITES.map((s) => ({
  property: `sc-domain:${s.domain}`,
  domain: s.domain,
  clicks_28d: summaryOf(s.domain).current.clicks,
  merged: s.domain === TG ? ['https://shop.trailgear.example/'] : [],
  added: false,
}));

const dashboards = [
  {
    id: 'trailgear-weekly',
    title: 'TrailGear weekly',
    site: TG,
    created_by: CLAUDE,
    prompt:
      'Build me a weekly view for TrailGear: the four numbers, what is dropping, what we shipped and whether it helped.',
    widgets: [
      { type: 'metric' as const, title: 'Clicks', span: 3 as const, measure: 'clicks' as const },
      {
        type: 'metric' as const,
        title: 'Impressions',
        span: 3 as const,
        measure: 'impressions' as const,
      },
      {
        type: 'metric' as const,
        title: 'Avg position',
        span: 3 as const,
        measure: 'position' as const,
      },
      { type: 'metric' as const, title: 'Open tasks', span: 3 as const, measure: 'tasks' as const },
      {
        type: 'trend' as const,
        title: 'Clicks vs impressions',
        span: 8 as const,
        metrics: ['clicks' as const, 'impressions' as const],
        days: 28 as const,
      },
      { type: 'outcomes' as const, title: 'Did our changes help', span: 4 as const },
      {
        type: 'table' as const,
        title: 'Dropping queries',
        span: 6 as const,
        object: 'queries' as const,
        view: 'dropping' as const,
        limit: 8,
      },
      {
        type: 'table' as const,
        title: 'Top pages',
        span: 6 as const,
        object: 'pages' as const,
        view: 'top' as const,
        limit: 8,
      },
      { type: 'changes' as const, title: 'What we shipped', span: 12 as const, limit: 8 },
    ],
    created_at: '2026-11-09T09:14:00.000Z',
    updated_at: '2026-11-16T08:02:00.000Z',
  },
  {
    id: 'all-sites-monday',
    title: 'All sites · Monday check',
    site: null,
    created_by: CLAUDE,
    prompt:
      'Every Monday: how all my sites did against the week before, and what is waiting for me.',
    widgets: [
      { type: 'metric' as const, title: 'Clicks', span: 3 as const, measure: 'clicks' as const },
      {
        type: 'metric' as const,
        title: 'Impressions',
        span: 3 as const,
        measure: 'impressions' as const,
      },
      { type: 'metric' as const, title: 'CTR', span: 3 as const, measure: 'ctr' as const },
      { type: 'metric' as const, title: 'Open tasks', span: 3 as const, measure: 'tasks' as const },
      {
        type: 'trend' as const,
        title: 'Clicks, all sites',
        span: 12 as const,
        metrics: ['clicks' as const],
        days: 28 as const,
      },
      { type: 'sites' as const, title: 'Clicks by site', span: 8 as const, limit: 10 },
      { type: 'tasks' as const, title: 'Waits for you', span: 4 as const, limit: 6 },
    ],
    created_at: '2026-10-05T07:30:00.000Z',
    updated_at: '2026-11-17T07:02:00.000Z',
  },
  {
    id: 'bakery-notes-recovery',
    title: 'Bakery Notes recovery',
    site: BK,
    created_by: CODEX,
    prompt:
      'Is Bakery Notes recovering after the November core update? Show what is dropping and which queries sit on page 2.',
    widgets: [
      { type: 'metric' as const, title: 'Clicks', span: 6 as const, measure: 'clicks' as const },
      {
        type: 'metric' as const,
        title: 'Avg position',
        span: 6 as const,
        measure: 'position' as const,
      },
      {
        type: 'trend' as const,
        title: 'Clicks per day',
        span: 12 as const,
        metrics: ['clicks' as const],
        days: 90 as const,
      },
      {
        type: 'table' as const,
        title: 'Dropping recipes',
        span: 6 as const,
        object: 'pages' as const,
        view: 'dropping' as const,
        limit: 8,
      },
      {
        type: 'table' as const,
        title: 'Page 2 queries',
        span: 6 as const,
        object: 'queries' as const,
        view: 'page2' as const,
        limit: 8,
      },
    ],
    created_at: '2026-11-12T10:20:00.000Z',
    updated_at: '2026-11-18T09:41:00.000Z',
  },
  {
    id: 'fleetbook-growth',
    title: 'Fleetbook growth',
    site: FB,
    created_by: CURSOR,
    prompt:
      'Which Fleetbook pages are growing and which queries sit on page 2 where a push would pay off?',
    widgets: [
      { type: 'metric' as const, title: 'Clicks', span: 6 as const, measure: 'clicks' as const },
      { type: 'metric' as const, title: 'CTR', span: 6 as const, measure: 'ctr' as const },
      {
        type: 'trend' as const,
        title: 'Clicks per day',
        span: 12 as const,
        metrics: ['clicks' as const],
        days: 28 as const,
      },
      {
        type: 'table' as const,
        title: 'Growing pages',
        span: 6 as const,
        object: 'pages' as const,
        view: 'growing' as const,
        limit: 8,
      },
      {
        type: 'table' as const,
        title: 'Page 2 queries',
        span: 6 as const,
        object: 'queries' as const,
        view: 'page2' as const,
        limit: 8,
      },
    ],
    created_at: '2026-11-03T13:05:00.000Z',
    updated_at: '2026-11-18T12:48:00.000Z',
  },
  {
    id: 'change-verdicts',
    title: 'Change verdicts',
    site: null,
    created_by: CLAUDE,
    prompt: null,
    widgets: [
      { type: 'outcomes' as const, title: 'Verdicts', span: 4 as const },
      { type: 'changes' as const, title: 'Latest changes', span: 8 as const, limit: 8 },
    ],
    created_at: '2026-10-12T08:00:00.000Z',
    updated_at: '2026-11-12T08:00:00.000Z',
  },
];

const out: Record<string, unknown> = {
  agents,
  alerts,
  budget,
  changes,
  dashboards,
  'gsc-properties': gscProperties,
  opportunities,
  'page-ai': pageAi,
  pages: pageRows,
  queries: queryRows,
  series,
  sites,
  summaries,
  tasks,
  'tool-calls': toolCalls,
  verdicts,
};
mkdirSync(OUT, { recursive: true });
for (const [name, data] of Object.entries(out))
  writeFileSync(`${OUT}/${name}.json`, `${JSON.stringify(data, null, 2)}\n`);

const read = (name: string): unknown => JSON.parse(readFileSync(`${OUT}/${name}.json`, 'utf8'));
const parsed = {
  sites: Site.array().parse(read('sites')),
  summaries: Summary.array().parse(read('summaries')),
  series: MetricSeries.array().parse(read('series')),
  pages: PageRow.array().parse(read('pages')),
  pageAi: PageDetail.pick({ site: true, path: true, ai_referrals: true, ai_crawlers: true })
    .array()
    .parse(read('page-ai')),
  queries: QueryRow.array().parse(read('queries')),
  changes: Change.array().parse(read('changes')),
  verdicts: Verdict.array().parse(read('verdicts')),
  tasks: Task.array().parse(read('tasks')),
  alerts: Alert.array().parse(read('alerts')),
  opportunities: Opportunity.array().parse(read('opportunities')),
  agents: AgentClient.array().parse(read('agents')),
  toolCalls: ToolCall.array().parse(read('tool-calls')),
  budget: Budget.parse(read('budget')),
  gscProperties: GscProperty.array().parse(read('gsc-properties')),
  dashboards: Dashboard.array().parse(read('dashboards')),
};

const domains = new Set(parsed.sites.map((s) => s.domain));
const changeIds = new Map(parsed.changes.map((c) => [c.id, c]));
const agentIds = new Set(parsed.agents.map((a) => a.id));
const problems: string[] = [];
const need = (ok: boolean, msg: string) => {
  if (!ok) problems.push(msg);
};
for (const [kind, rows] of Object.entries({
  summaries: parsed.summaries,
  series: parsed.series,
  pages: parsed.pages,
  queries: parsed.queries,
  changes: parsed.changes,
  verdicts: parsed.verdicts,
  tasks: parsed.tasks,
  alerts: parsed.alerts,
  opportunities: parsed.opportunities,
  pageAi: parsed.pageAi,
}))
  for (const r of rows as { site: string }[])
    need(domains.has(r.site), `${kind}: unknown site ${r.site}`);
for (const v of parsed.verdicts) {
  const c = changeIds.get(v.change_id);
  need(!!c, `verdict ${v.id}: change missing`);
  need(c?.verdict === v.outcome, `verdict ${v.id}: change outcome differs`);
}
for (const c of parsed.changes)
  need(
    !c.verdict || parsed.verdicts.some((v) => v.change_id === c.id),
    `change ${c.id}: verdict row missing`,
  );
for (const t of parsed.tasks) {
  if (!t.change_id) continue;
  const v = parsed.verdicts.find((x) => x.change_id === t.change_id);
  need(!!v, `task ${t.id}: no verdict`);
  need(t.status !== 'done' || t.outcome === v?.outcome, `task ${t.id}: outcome differs`);
}
for (const a of parsed.pageAi)
  need(
    parsed.pages.some((p) => p.site === a.site && p.path === a.path),
    `page-ai: no page ${a.path}`,
  );
for (const c of parsed.toolCalls) {
  need(agentIds.has(c.client_id), `tool call ${c.id}: unknown client`);
  need(!c.site || domains.has(c.site), `tool call ${c.id}: unknown site`);
}
for (const a of parsed.agents)
  for (const s of a.sites) need(domains.has(s), `agent ${a.id}: unknown site ${s}`);
for (const d of parsed.dashboards) {
  need(agentIds.has(d.created_by), `dashboard ${d.id}: unknown creator`);
  need(d.site === null || domains.has(d.site), `dashboard ${d.id}: unknown site`);
}
for (const s of parsed.summaries) {
  const clicks = sum(parsed.pages.filter((p) => p.site === s.site).map((p) => p.clicks));
  need(clicks <= s.current.clicks, `pages of ${s.site} exceed site clicks`);
}
need(new Set(parsed.tasks.map((t) => t.id)).size === parsed.tasks.length, 'duplicate task ids');
need(
  parsed.tasks.some((t) => t.id === 'T-12' && t.status === 'new'),
  'T-12 must be a new task',
);
need(
  parsed.tasks.some((t) => t.id === 'T-7' && t.outcome === 'helped'),
  'T-7 must be done and helped',
);
for (const id of ['trailgear-weekly', 'all-sites-monday'])
  need(
    parsed.dashboards.some((d) => d.id === id),
    `dashboard ${id} missing`,
  );
need(
  !!parsed.dashboards
    .find((d) => d.id === 'trailgear-weekly')
    ?.widgets.some((w) => w.title === 'What we shipped'),
  'trailgear-weekly needs a "What we shipped" widget',
);
if (problems.length) throw new Error(`demo data is inconsistent:\n${problems.join('\n')}`);

const column = (s: string) =>
  parsed.tasks
    .filter((t) => t.status === s)
    .map((t) => t.id)
    .join(' ');
console.log(calibration.join('\n'));
for (const s of parsed.summaries)
  console.log(
    `${s.site}: clicks ${s.current.clicks} (prev ${s.previous.clicks}), impressions ${s.current.impressions}, position ${s.current.position}`,
  );
console.log(`needs you (new): ${column('new')}`);
console.log(`with agent: ${column('agent')}`);
console.log(`measuring: ${column('measuring')}`);
console.log(`done: ${column('done')}`);
console.log(`dashboards: ${parsed.dashboards.map((d) => d.id).join(', ')}`);
console.log(`files written to ${OUT}`);
console.log(`showcase page: ${SHOWCASE}`);
