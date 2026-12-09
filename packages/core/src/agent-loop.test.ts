import { describe, expect, it } from 'vitest';
import {
  changeRisk,
  diffRisk,
  dispatchDue,
  dispatchRequest,
  type MergeFacts,
  maskRunner,
  mergeDecision,
  RISK_CLICKS,
} from './agent-loop.ts';

const safe = changeRisk({ kind: 'title', path: '/blog/a', clicks28: 3 });
const ok: MergeFacts = {
  allowed: true,
  logged: true,
  branch: 'seoagentmcp/t-12',
  author: 'github-actions[bot]',
  expectedAuthor: 'github-actions[bot]',
  headSha: 'abc123',
  ciSha: 'abc123',
  ci: 'success',
  risk: safe,
};

describe('diffRisk', () => {
  it.each([
    ['/blog/post', ['src/pages/blog/post.md']],
    ['/blog/post/', ['content/blog/post/index.mdx', 'content/blog/post.md']],
    ['/', ['src/pages/index.astro']],
    ['/', ['app/page.tsx']],
    ['/about', ['app/about/page.tsx']],
    ['/blog/About', ['src/pages/blog/About.astro']],
    ['/about', ['app/about/page.ts']],
  ])('lets %s through with %j', (page, files) => {
    expect(diffRisk(page, files).risky).toBe(false);
  });

  it.each([
    ['/g', ['src/pages/pricing.astro']],
    ['/s/pricing', ['src/pages/pricing.astro']],
    ['/pricing', ['src/pages/enterprise-pricing.astro']],
    ['/about', ['src/pages/xabout.astro']],
    ['/about', ['src/pages/pricing/about.astro']],
    ['/', ['src/pages/blog/index.astro']],
    ['/pricing', ['lib/pricing.ts']],
    ['/about', ['src/pages/About.astro']],
    ['/About', ['src/pages/about.astro']],
    ['/k', ['src/pages/\u212a.astro']],
    ['/\u212a', ['src/pages/k.astro']],
    ['/caf\u00e9', ['src/pages/caf\u00e9.astro']],
    ['/post', ['src/content/blog/post.md']],
    ['/blog/post', ['src/content/blog/post.md']],
    ['/about', ['src/pages/about/page.astro']],
    ['/about', ['app/about/index.tsx']],
    ['/blog/post', ['app/blog/post.tsx']],
    ['/docs/x', ['docs/docs/x.mdx']],
    ['/posts/x', ['posts/x.md']],
    ['/about', ['SRC/PAGES/about.astro']],
    ['/about', ['src/pages/about.ASTRO']],
    ['/about', ['src/pages/about.ts']],
    ['/about', ['src/pages/about.js']],
    ['/about', ['src/pages/about']],
    ['/about', ['src/pages/about.php']],
    ['/about', ['src/pages/about.md.bak']],
    ['/blog/post', []],
    ['/blog/post', ['src/pages/blog/other.md']],
    ['/blog/post', ['src/pages/blog/post.md', 'src/pages/blog/other.md']],
    ['/blog/post', ['src/pages/blog/post.md', 'public/robots.txt']],
    ['/blog/post', ['src/pages/blog/post.md', 'public/sitemap-index.xml']],
    ['/blog/post', ['src/layouts/Base.astro']],
    ['/blog/post', ['src/pages/blog/post.md', 'astro.config.mjs']],
    ['/blog/post', ['src/pages/blog/post.md', '.github/workflows/ci.yml']],
    ['/blog/post', ['src/pages/blog/post.md', 'package.json']],
    ['/blog/post', ['src/pages/blog/post.md', 'src/components/template.tsx']],
    ['/blog/post', Array.from({ length: 300 }, () => 'src/pages/blog/post.md')],
  ])('sends %s with %j to the owner', (page, files) => {
    expect(diffRisk(page, files).risky).toBe(true);
  });
});

describe('changeRisk', () => {
  it('a quiet page with a page-level kind is safe', () => expect(safe.risky).toBe(false));

  it('site-wide kinds and a missing path are risky whatever the clicks', () => {
    for (const kind of ['robots', 'template', 'redirect'] as const)
      expect(changeRisk({ kind, path: '/a', clicks28: 0 }).risky).toBe(true);
    expect(changeRisk({ kind: 'title', path: null, clicks28: 0 }).risky).toBe(true);
  });

  it('the click threshold is inclusive', () => {
    const at = (clicks28: number) => changeRisk({ kind: 'content', path: '/a', clicks28 }).risky;
    expect([at(RISK_CLICKS - 1), at(RISK_CLICKS)]).toEqual([false, true]);
  });
});

describe('mergeDecision', () => {
  it('merges an own, logged, safe pull request with CI green on the head commit', () =>
    expect(mergeDecision(ok).merge).toBe(true));

  const blocked: [string, Partial<MergeFacts>][] = [
    ['the owner did not allow it', { allowed: false }],
    ['the branch is not ours', { branch: 'feature/x' }],
    ['the author is someone else', { author: 'a-human' }],
    ['the author is empty on both sides', { author: '', expectedAuthor: '' }],
    ['the branch climbs out of the prefix', { branch: 'seoagentmcp/../main' }],
    ['the branch has no name after the prefix', { branch: 'seoagentmcp/' }],
    ['no change is logged for it', { logged: false }],
    ['the change is risky', { risk: changeRisk({ kind: 'robots', path: null, clicks28: 0 }) }],
    ['CI ran on an older commit', { ciSha: 'old999' }],
    ['the head commit is unknown', { headSha: '', ciSha: '' }],
    ['CI is red', { ci: 'failure' }],
    ['CI is still running', { ci: 'pending' }],
    ['there is no CI', { ci: 'none' }],
  ];
  it.each(blocked)('does not merge when %s', (_, patch) =>
    expect(mergeDecision({ ...ok, ...patch }).merge).toBe(false),
  );
});

describe('dispatch', () => {
  const now = new Date('2026-12-08T12:00:00Z');

  it('wakes a site at most once an hour', () => {
    expect(dispatchDue(null, now)).toBe(true);
    expect(dispatchDue('2026-12-08T11:00:01Z', now)).toBe(false);
    expect(dispatchDue('2026-12-08T11:00:00Z', now)).toBe(true);
  });

  it('turns owner/repo into a repository_dispatch call with the token', () => {
    const r = dispatchRequest('acme/site', 'ghp_fake', { site: 'example.com', reason: 'drop' });
    expect(r.url).toBe('https://api.github.com/repos/acme/site/dispatches');
    expect(JSON.parse(String(r.init.body))).toEqual({
      event_type: 'seoagentmcp',
      client_payload: { site: 'example.com', reason: 'drop' },
    });
    expect((r.init.headers as Record<string, string>).authorization).toBe('Bearer ghp_fake');
  });

  it('posts the payload as is to any other address', () => {
    const r = dispatchRequest('https://runner.dev/hook', null, { site: 'a.com', reason: 'x' });
    expect(r.url).toBe('https://runner.dev/hook');
    expect(JSON.parse(String(r.init.body))).toEqual({ site: 'a.com', reason: 'x' });
    expect((r.init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it.each([
    'http://runner.dev/hook',
    'https://169.254.169.254/latest',
    'https://2130706433/',
    'https://[::1]/hook',
    'https://localhost/hook',
    'https://app.localhost/hook',
    'https://db.internal/hook',
    'https://printer.local/hook',
    'https://intranet/hook',
    'https://user:pw@runner.dev/hook',
    'https://runner.dev:8443/hook',
    'https://localhost./x',
    'https://localhost。/x',
    'https://localhost%2E/x',
    'https://metadata.google.internal./x',
    'https://foo.local./x',
    'https://x.localhost./x',
    'https://nas.lan/x',
    'https://a.test/x',
    'https://a.invalid/x',
    'https://a.home/x',
    'https://a.intranet/x',
    'https://runner.example/x',
    'https://router.home.arpa/x',
    'https://git.corp/x',
    'https://127.0.0.1./x',
    '../..',
    'a/..',
    './.',
  ])('refuses the runner address %s', (target) =>
    expect(() => dispatchRequest(target, null, { site: 'a.com', reason: 'x' })).toThrow(),
  );

  it('shows only the owner/repo or the host of a runner address', () => {
    expect(maskRunner('acme/site')).toBe('acme/site');
    expect(maskRunner('https://api.github.com/repos/acme/site/dispatches')).toBe('acme/site');
    expect(maskRunner('https://runner.dev/hook/s3cret?key=abc')).toBe('runner.dev');
  });
});
