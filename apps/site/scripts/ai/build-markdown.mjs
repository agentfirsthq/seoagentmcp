// After the build: every page also as Markdown at <page>/index.md, for AI agents and answer engines. negotiate.mjs
// serves it to requests that ask for text/markdown and names it in each page's Link header; the layout names it in
// <head> with <link rel="alternate" type="text/markdown" href="index.md">.
//
//   node scripts/ai/build-markdown.mjs dist https://example.com
//
// Pages without <main>, and pages marked noindex, get no twin. Writes nothing else: llms.txt stays hand-written.

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageToMarkdown } from './page-to-markdown.mjs';

/** Every built page's path ('/', '/pricing/'); '_astro' and other underscore folders are assets. */
function pagesIn(dist) {
  const found = [];
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (!name.startsWith('_')) walk(path, `${rel}${name}/`);
      } else if (name === 'index.html') found.push(`/${rel}`);
    }
  };
  walk(dist, '');
  return found;
}

const [dist, site] = process.argv.slice(2);
if (!dist || !site) {
  console.error('usage: build-markdown.mjs <dist> <https://site>');
  process.exit(1);
}
const origin = site.replace(/\/$/, '');
let written = 0;
let skipped = 0;
for (const path of pagesIn(dist)) {
  const markdown = pageToMarkdown(
    readFileSync(join(dist, path, 'index.html'), 'utf8'),
    `${origin}${path}`,
  );
  if (!markdown) {
    skipped++;
    continue;
  }
  writeFileSync(join(dist, path, 'index.md'), markdown);
  written++;
}
console.log(`markdown twins: ${written} written, ${skipped} skipped (no <main> or noindex)`);
if (written === 0) process.exit(1);
