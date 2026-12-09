import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

const postUpdated = Object.fromEntries(
  readdirSync('src/content/blog')
    .filter((f) => f.endsWith('.md'))
    .map((f) => [
      f.slice(0, -3),
      readFileSync(`src/content/blog/${f}`, 'utf8').match(/^updated:\s*(\S+)/m)?.[1],
    ]),
);

function lastCommit(file) {
  if (!existsSync(file)) return undefined;
  return (
    execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { encoding: 'utf8' }).trim() ||
    undefined
  );
}

// Bing uses lastmod to decide what to recrawl, so it must change only when the page does.
function lastmod(path) {
  const [first, second] = path.split('/').filter(Boolean);
  if (first === 'blog' && second) return postUpdated[second];
  if (first === 'blog') return Object.values(postUpdated).sort().at(-1);
  if (first === 'vs' && second) return lastCommit(`src/content/vs/${second}.md`);
  if (first && !second && existsSync(`src/content/features/${first}.md`))
    return lastCommit(`src/content/features/${first}.md`);
  return lastCommit(first ? `src/pages/${first}/index.astro` : 'src/pages/index.astro');
}

export default defineConfig({
  site: 'https://seoagentmcp.com',
  trailingSlash: 'always',
  integrations: [
    react(),
    sitemap({
      filter: (page) => !page.endsWith('/404/'),
      serialize: (item) => {
        const date = lastmod(new URL(item.url).pathname);
        return date ? { ...item, lastmod: date } : item;
      },
    }),
  ],
  build: { inlineStylesheets: 'auto' },
});
