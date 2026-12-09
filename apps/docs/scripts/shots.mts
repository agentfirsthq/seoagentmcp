// Captures the docs screenshots from the test environment in apps/web/vite.docs-shots.config.ts: fictional demo
// fixtures on :5175, an empty throwaway D1 on :5174 for DATA_SOURCE=db screens. Usage: node scripts/shots.mts [name...]
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type BrowserContext, chromium, type Page } from '@playwright/test';

type Shot = {
  name: string;
  path: string;
  ready: string;
  env?: 'fixtures' | 'claim' | 'db';
  width?: number;
  height?: number;
};

const FIXTURES = process.env.FIXTURES_URL ?? 'http://localhost:5175';
const DB = process.env.DB_URL ?? 'http://localhost:5174';
const OUT = new URL('../static/img/shots/', import.meta.url).pathname;
const OWNER = join(tmpdir(), 'seoagentmcp-docs-owner.json');
const SCALE = 2;
const REAL_DOMAIN =
  /\b(?!seoagentmcp\.com\b)[a-z0-9-]+\.(?!example\b)(app|com|dev|io|net|org|pl|de|ru)\b/i;
const WEBP_WIDTH = 1600;

const shots: Shot[] = [
  {
    name: 'claim',
    path: '/signin',
    ready: 'Make this install yours',
    env: 'claim',
    width: 1100,
    height: 720,
  },
  {
    name: 'onboarding-agent',
    path: '/onboarding/agent',
    ready: 'Connect your agent',
    width: 1100,
    height: 760,
  },
  {
    name: 'onboarding-connected',
    path: '/onboarding/agent?connected=1',
    ready: 'is connected',
    width: 1100,
    height: 620,
  },
  {
    name: 'onboarding-sites',
    path: '/onboarding/sites',
    ready: 'Pick your sites',
    width: 1100,
    height: 760,
  },
  { name: 'tasks', path: '/tasks', ready: 'Tasks', width: 1060, height: 720 },
  { name: 'task', path: '/tasks/T-12', ready: 'wide feet' },
  { name: 'sites', path: '/sites', ready: 'Sites' },
  { name: 'site', path: '/sites/trailgear.example', ready: 'Recent changes', height: 1000 },
  {
    name: 'page',
    path: '/page?site=trailgear.example&path=%2Fguides%2Fhow-to-choose-hiking-boots',
    ready: 'Visits from AI assistants',
    height: 1000,
  },
  { name: 'queries', path: '/queries', ready: 'Queries' },
  { name: 'changes', path: '/changes', ready: 'Changes' },
  { name: 'data', path: '/data?site=trailgear.example', ready: 'Data' },
  { name: 'dashboards', path: '/dashboards', ready: 'Dashboards', height: 640 },
  {
    name: 'dashboard',
    path: '/dashboards/trailgear-weekly',
    ready: 'What we shipped',
    height: 1000,
  },
  { name: 'settings-agents', path: '/settings/agents', ready: 'Connected agents' },
  { name: 'settings-keys', path: '/settings/keys', ready: 'API keys', height: 640 },
  { name: 'settings-budget', path: '/settings/budget', ready: 'Limits' },
  {
    name: 'settings-connections',
    path: '/settings/connections',
    ready: 'Connections',
    env: 'db',
    height: 1100,
  },
  { name: 'settings-notifications', path: '/settings/notifications', ready: 'Where', env: 'db' },
  { name: 'settings-appearance', path: '/settings/appearance', ready: 'Appearance', env: 'db' },
];

async function signInOwner(context: BrowserContext) {
  const saved = existsSync(OWNER) ? JSON.parse(readFileSync(OWNER, 'utf8')) : null;
  const owner = saved ?? {
    email: `docs-${randomBytes(3).toString('hex')}@example.test`,
    password: randomBytes(18).toString('base64url'),
  };
  const path = saved ? 'sign-in/email' : 'owner/claim';
  const res = await context.request.post(`${DB}/api/auth/${path}`, {
    data: owner,
    headers: { origin: DB },
  });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  writeFileSync(OWNER, JSON.stringify(owner), { mode: 0o600 });
}

async function capture(page: Page, shot: Shot, theme: string) {
  const base = (shot.env ?? 'fixtures') === 'fixtures' ? FIXTURES : DB;
  await page.setViewportSize({ width: shot.width ?? 1280, height: shot.height ?? 800 });
  const res = await page.goto(base + shot.path, { timeout: 90_000 });
  if (!res?.ok()) throw new Error(`${shot.name}: HTTP ${res?.status()}`);
  await page.getByText(shot.ready).first().waitFor();
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.recharts-responsive-container')].every((c) =>
      c.querySelector('svg'),
    ),
  );
  await page.evaluate(() => document.fonts.ready);
  const leak = (await page.locator('body').innerText()).match(REAL_DOMAIN);
  if (leak) throw new Error(`${shot.name}: "${leak[0]}" is not a demo domain`);
  const png = join(OUT, `${shot.name}-${theme}.png`);
  await page.screenshot({ path: png, animations: 'disabled' });
  const webp = png.replace(/\.png$/, '.webp');
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    '82',
    '-resize',
    String(WEBP_WIDTH),
    '0',
    png,
    '-o',
    webp,
  ]);
  rmSync(png);
}

const only = process.argv.slice(2);
const todo = only.length ? shots.filter((s) => only.includes(s.name)) : shots;
mkdirSync(OUT, { recursive: true });
const manifestPath = join(OUT, 'shots.json');
const manifest: Record<string, { width: number; height: number }> = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : {};

const browser = await chromium.launch({ channel: 'chrome' });
for (const env of ['fixtures', 'claim', 'db'] as const) {
  const batch = todo.filter((s) => (s.env ?? 'fixtures') === env);
  if (!batch.length) continue;
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ deviceScaleFactor: SCALE });
    await context.addInitScript((t) => localStorage.setItem('theme', t), theme);
    const page = await context.newPage();
    for (const shot of batch) {
      if (env === 'db' && !(await context.cookies(DB)).length) await signInOwner(context);
      await capture(page, shot, theme);
      const w = shot.width ?? 1280;
      manifest[shot.name] = {
        width: WEBP_WIDTH,
        height: Math.round(((shot.height ?? 800) * WEBP_WIDTH) / w),
      };
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      console.log(`${shot.name} ${theme}`);
    }
    await context.close();
  }
}
await browser.close();
