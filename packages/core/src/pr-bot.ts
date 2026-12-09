// Pull-request check: the pages a diff touches, preview vs production on them, and the comment that says so.
// note: file → URL is a convention table; an unknown router needs `roots` in the repo hints, dynamic routes are skipped.
import { normalizePath } from './normalize-path.ts';
import { attr, type PageFields, readPage } from './page-watch.ts';
import { isPublicHttpsUrl } from './public-url.ts';
import { hostOf } from './referrer.ts';
import { scanBlocks, scanTags } from './tag-scan.ts';

export const COMMENT_MARKER = '<!-- seoagentmcp-pr-bot -->';
export const MAX_PAGES = 10;

const ROOTS = [
  'src/content',
  'src/pages',
  'src/routes',
  'src/app',
  'content',
  'pages',
  'routes',
  'app',
  'public',
];
const PAGE_EXT = /\.(?:astro|tsx|jsx|ts|js|vue|svelte|md|mdx|html)$/;
const ENTRY = /\/(?:index|page|\+page|route)$/;
const STATIC = new Set(['/robots.txt', '/sitemap.xml']);
const NOT_THE_SITE =
  /^(?:\.|docs?\/|tests?\/|__tests__\/|e2e\/|scripts\/)|\.(?:test|spec)\.|(?:^|\/)(?:readme|license|changelog)|lock(?:b)?\.(?:json|yaml|yml)$|\.lock$/i;

export const siteFiles = (files: string[]) => files.filter((f) => !NOT_THE_SITE.test(f));

export function pathsFromFiles(files: string[], roots: string[] = []): string[] {
  const all = [...roots.map((r) => r.replace(/^\/|\/$/g, '')), ...ROOTS].sort(
    (a, b) => b.length - a.length,
  );
  const out = new Set<string>();
  for (const file of siteFiles(files)) {
    const root = all.find((r) => file.startsWith(`${r}/`));
    if (!root) continue;
    let rest = file.slice(root.length + 1);
    if (!STATIC.has(`/${rest}`)) {
      if (!PAGE_EXT.test(rest)) continue;
      rest = `/${rest.replace(PAGE_EXT, '')}`.replace(ENTRY, '') || '/';
    } else rest = `/${rest}`;
    const segments = rest.split('/').filter(Boolean);
    if (segments.some((s) => /[[\]]|^[_+]|^layout$|^404$|^500$/.test(s))) continue;
    out.add(normalizePath(`/${segments.filter((s) => !/^\(.*\)$/.test(s)).join('/')}`));
  }
  return [...out].sort();
}

export function previewBase(
  template: string | undefined,
  pr: { number: number; sha: string; branch: string },
) {
  if (!template) return null;
  const slug = pr.branch
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const base = template
    .replace(/\{pr\}/g, () => String(pr.number))
    .replace(/\{sha\}/g, () => encodeURIComponent(pr.sha.slice(0, 8)))
    .replace(/\{branch\}/g, () => encodeURIComponent(slug))
    .replace(/\/$/, '');
  return isPublicHttpsUrl(base) && !/[?#]/.test(base) ? base : null;
}

export type PageView = PageFields & { status: number; links: string[]; schemaTypes?: string[] };

/** `@type`s of the page's JSON-LD blocks, sorted; a block that does not parse counts as `invalid`. */
export function schemaTypes(html: string): string[] {
  const out: string[] = [];
  const collect = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    if (o['@graph']) collect(o['@graph']);
    const type = o['@type'];
    if (typeof type === 'string') out.push(type);
    else if (Array.isArray(type))
      out.push(...type.filter((x): x is string => typeof x === 'string'));
  };
  for (const b of scanBlocks(html, 'script', 50)) {
    const open = html.slice(b.start, b.innerStart);
    if (!/application\/ld\+json/i.test(open)) continue;
    try {
      collect(JSON.parse(html.slice(b.innerStart, b.innerEnd)));
    } catch {
      out.push('invalid');
    }
  }
  return [...new Set(out)].sort();
}

const LINK_TAGS = 5000;

export function readLinks(html: string, base: string): string[] {
  const out = new Set<string>();
  for (const tag of scanTags(html, 'a', LINK_TAGS)) {
    const href = (attr(tag, 'href') ?? '').trim();
    if (!href || /^(?:#|mailto:|tel:|javascript:)/i.test(href)) continue;
    try {
      const url = new URL(href, base);
      if (hostOf(url.href) === hostOf(base)) out.add(normalizePath(url.pathname));
    } catch {}
  }
  return [...out];
}

export const viewOf = (html: string | null, status: number, url: string): PageView => ({
  ...(html === null
    ? { title: null, metaDescription: null, h1: null, canonical: null, noindex: false }
    : readPage(html)),
  status,
  links: html === null ? [] : readLinks(html, url),
  schemaTypes: html === null ? [] : schemaTypes(html),
});

export type PageDiff = {
  field:
    | 'status'
    | 'title'
    | 'meta_description'
    | 'robots'
    | 'canonical'
    | 'internal_links'
    | 'schema';
  before: string | null;
  after: string | null;
  risk: boolean;
};

const MAX_CELL = 120;
const clip = (s: string) => Array.from(s).slice(0, MAX_CELL).join('');

const sample = (paths: string[]) => paths.slice(0, 3).map(clip).join(', ');

const UNRESOLVED = './';

const canon = (c: string | null, hosts: string[], page: string | undefined) => {
  if (!c) return c;
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(c))
    return hosts.includes(hostOf(c.startsWith('//') ? `https:${c}` : c)) ? normalizePath(c) : c;
  if (/^[a-z][a-z0-9+.-]*:/i.test(c)) return c;
  if (c.startsWith('/')) return normalizePath(c);
  if (!page) return UNRESOLVED + normalizePath(c).split('/').pop();
  try {
    return normalizePath(new URL(c, `https://page.invalid${page}`).pathname);
  } catch {
    return c;
  }
};

const sameCanonical = (a: string | null, b: string | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    (a.startsWith(UNRESOLVED) || b.startsWith(UNRESOLVED)) &&
    a.split('/').pop() === b.split('/').pop());

export function comparePages(
  prod: PageView,
  preview: PageView,
  hosts: { prod: string; preview: string },
  page?: string,
): PageDiff[] {
  const out: PageDiff[] = [];
  const add = (d: PageDiff) => out.push(d);
  if (prod.status !== preview.status)
    add({
      field: 'status',
      before: String(prod.status),
      after: String(preview.status),
      risk: preview.status === 0 || preview.status >= 400,
    });
  if (prod.title !== preview.title)
    add({ field: 'title', before: prod.title, after: preview.title, risk: preview.title === null });
  if (prod.metaDescription !== preview.metaDescription)
    add({
      field: 'meta_description',
      before: prod.metaDescription,
      after: preview.metaDescription,
      risk: preview.metaDescription === null,
    });
  if (prod.noindex !== preview.noindex)
    add({
      field: 'robots',
      before: prod.noindex ? 'noindex' : 'index',
      after: preview.noindex ? 'noindex' : 'index',
      risk: preview.noindex,
    });
  const was = canon(prod.canonical, [hosts.prod], page);
  const now = canon(preview.canonical, [hosts.preview, hosts.prod], page);
  if (!sameCanonical(was, now)) add({ field: 'canonical', before: was, after: now, risk: true });
  const gone = prod.links.filter((l) => !preview.links.includes(l));
  const added = preview.links.filter((l) => !prod.links.includes(l));
  if (gone.length || added.length)
    add({
      field: 'internal_links',
      before: gone.length ? `${gone.length} removed: ${sample(gone)}` : null,
      after: added.length ? `${added.length} added: ${sample(added)}` : null,
      risk: gone.length > added.length && gone.length >= 3,
    });
  const before = prod.schemaTypes ?? [];
  const after = preview.schemaTypes ?? [];
  if (before.join() !== after.join())
    add({
      field: 'schema',
      before: before.join(', ') || null,
      after: after.join(', ') || null,
      risk: after.includes('invalid') || before.some((x) => !after.includes(x)),
    });
  return out;
}

export type PageReport = { path: string; share: number; diffs: PageDiff[] | null };

const LABEL: Record<PageDiff['field'], string> = {
  status: 'status',
  title: 'title',
  meta_description: 'description',
  robots: 'robots',
  canonical: 'canonical',
  internal_links: 'links',
  schema: 'JSON-LD',
};
const MAX_COMMENT = 60_000;
const ZWSP = '​';

// Page titles are written by the site's rivals or the PR author: no mentions, autolinks, issue keys,
// HTML or table breaks may survive into the comment. Paths and URLs go into code spans instead.
export const escapeMd = (v: string) =>
  v
    .replace(/\s+/g, ' ')
    .replace(/[\\`*_[\]()<>|&~!]/g, '\\$&')
    .replace(/@/g, `@${ZWSP}`)
    .replace(/#/g, `#${ZWSP}`)
    .replace(/\b([A-Za-z]{2,})-(\d+)(?![\w-])/g, `$1-${ZWSP}$2`)
    .replace(/(\w):\/\//g, `$1:${ZWSP}//`)
    .replace(/\bwww\./gi, `www${ZWSP}.`);

export function codeSpan(v: string) {
  const flat = v.replace(/\s+/g, ' ').replace(/\|/g, '\\|');
  const longest = Math.max(0, ...(flat.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad = flat.startsWith('`') || flat.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${flat}${pad}${fence}`;
}

const cell = (field: PageDiff['field'], v: string | null) => {
  if (v === null) return 'none';
  return field === 'canonical' ? codeSpan(clip(v)) : `"${escapeMd(clip(v))}"`;
};

const linkList = (v: string) => {
  const [, head = '', paths = ''] = v.match(/^(\d+ \w+): (.*)$/s) ?? [];
  return `${head}: ${paths.split(', ').map(codeSpan).join(', ')}`;
};
const percent = (share: number) => `${(share * 100).toFixed(share >= 0.1 ? 0 : 1)}%`;

const changes = (diffs: PageDiff[] | null) => {
  if (diffs === null) return 'preview not compared';
  if (!diffs.length) return 'no change in title, description, robots, canonical or links';
  return diffs
    .map((d) => {
      const what =
        d.field === 'internal_links'
          ? [d.before, d.after]
              .filter((s): s is string => Boolean(s))
              .map(linkList)
              .join('; ')
          : `${cell(d.field, d.before)} → ${cell(d.field, d.after)}`;
      return `${d.risk ? '**' : ''}${LABEL[d.field]}: ${what}${d.risk ? '**' : ''}`;
    })
    .join('<br>');
};

export function renderComment(r: {
  pages: PageReport[];
  hidden: number;
  total: number;
  previewUrl: string | null;
}): string {
  const risky = r.pages.filter((p) => p.diffs?.some((d) => d.risk)).length;
  const lines = [
    COMMENT_MARKER,
    '### SEO check',
    '',
    r.pages.length
      ? `This PR changes ${r.pages.length + r.hidden} page${r.pages.length + r.hidden === 1 ? '' : 's'}, ${percent(r.total)} of the site's clicks over the last 28 days.${risky ? ` ${risky} of them ${risky === 1 ? 'needs' : 'need'} a look: the bold changes can cost clicks.` : ''}`
      : 'No page of the site is changed by this PR.',
  ];
  if (r.pages.length) {
    lines.push('', '| Page | Clicks | Preview vs production |', '| --- | --- | --- |');
    for (const p of r.pages)
      lines.push(`| ${codeSpan(clip(p.path))} | ${percent(p.share)} | ${changes(p.diffs)} |`);
    if (r.hidden) lines.push('', `${r.hidden} more page${r.hidden === 1 ? '' : 's'} not shown.`);
  }
  lines.push(
    '',
    r.previewUrl
      ? `Compared with ${codeSpan(clip(r.previewUrl))}. After the merge, the change is logged and measured against control pages.`
      : 'No preview URL is set for this repository, so the pages were not compared. After the merge, the change is logged and measured against control pages.',
  );
  const body = lines.join('\n');
  if (body.length <= MAX_COMMENT) return body;
  const note = '\n\n_Comment truncated: it was longer than GitHub allows._';
  const keep = body.slice(0, MAX_COMMENT - note.length);
  return keep.slice(0, keep.lastIndexOf('\n')) + note;
}
