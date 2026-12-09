import { expect, type Page, test } from '@playwright/test';

// Every screen in light and dark at desktop, tablet and phone width, with no horizontal page scroll.
// Files land in e2e/shots/<name>-<theme>-<width>.png: review artifacts for humans, not baselines compared by the tests.
// `ready` is a heading or text that proves the screen actually rendered (not a blank page or an error page).
const screens: [name: string, path: string, ready: (page: Page) => ReturnType<Page['locator']>][] =
  [
    ['signin', '/signin', heading('Your search data, for your agent')],
    ['onboarding-sites', '/onboarding/sites', heading('Pick your sites')],
    ['onboarding-agent', '/onboarding/agent', heading('Connect your agent')],
    [
      'onboarding-agent-connected',
      '/onboarding/agent?connected=1',
      heading(/Claude Code made its first call/),
    ],
    ['tasks', '/tasks', heading('Tasks')],
    ['task', '/tasks/T-12', heading(/wide feet/)],
    ['task-verdict', '/tasks/T-6', heading(/Trekking Pole Length/)],
    ['sites', '/sites', heading('Sites')],
    ['site', '/sites/trailgear.example', heading('Recent changes')],
    [
      'page',
      '/page?site=trailgear.example&path=%2Fguides%2Fhow-to-choose-hiking-boots',
      heading('Visits from AI assistants'),
    ],
    ['data', '/data?site=trailgear.example', heading('Data')],
    ['queries', '/queries', heading('Queries')],
    ['pages', '/pages', heading('Pages')],
    ['changes', '/changes', heading('Changes')],
    ['ai-answers', '/ai-answers?site=trailgear.example', heading('Pages assistants link to')],
    ['competitors', '/competitors', heading('Competitor pages')],
    ['signal', '/signal', heading('When something needs you')],
    ['settings-agents', '/settings/agents', heading('Connected agents')],
    ['settings-budget', '/settings/budget', heading('Limits')],
    ['settings-keys', '/settings/keys', heading('API keys')],
    ['settings-notifications', '/settings/notifications', heading('Where')],
    ['dashboards', '/dashboards', heading('Dashboards')],
    ['dashboard', '/dashboards/trailgear-weekly', heading('What we shipped')],
    ['dashboard-all', '/dashboards/all-sites-monday', heading('Clicks by site')],
    ['empty-sites', '/sites?ds=empty', heading('Sites')],
    ['empty-ai-answers', '/ai-answers?ds=empty', heading('Set up AI answers')],
    ['error-sites', '/sites?ds=error', (page) => page.getByText('Data source unavailable').first()],
  ];

function heading(name: string | RegExp) {
  return (page: Page) =>
    page.getByRole('heading', { name, exact: typeof name === 'string' }).first();
}

const themes = ['light', 'dark'] as const;
const widths = [1440, 768, 375] as const;

async function shot(
  page: Page,
  [name, path, ready]: (typeof screens)[number],
  theme: string,
  width: number,
) {
  const isError = name === 'error-sites';
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (m.location().url.endsWith('/favicon.ico')) return;
    // The forced error screen is served with HTTP 500, which the browser reports as a failed resource.
    if (isError && /Failed to load resource|Data source unavailable/.test(m.text())) return;
    problems.push(`console.error: ${m.text()}`);
  });

  await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
  await page.addInitScript((t) => localStorage.setItem('theme', t), theme);
  const res = await page.goto(path);
  expect(res?.status()).toBe(isError ? 500 : 200);
  await expect(ready(page)).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.recharts-responsive-container')].every((c) =>
      c.querySelector('svg'),
    ),
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
  // The shell scrolls inside its main column, so grow the viewport to the tallest scroller.
  const tall = await page.evaluate(() =>
    Math.max(...[...document.querySelectorAll('body *')].map((e) => e.scrollHeight)),
  );
  const height = Math.min(Math.max(tall, width > 800 ? 900 : 844), 4000);
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await page.screenshot({
    path: `e2e/shots/${name}-${theme}-${width}.png`,
    fullPage: true,
    animations: 'disabled',
  });
  expect(problems).toEqual([]);
}

for (const screen of screens)
  for (const theme of themes)
    for (const width of widths)
      test(`${screen[0]} ${theme} ${width}`, ({ page }) => shot(page, screen, theme, width));
