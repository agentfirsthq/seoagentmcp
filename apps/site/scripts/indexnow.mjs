// Tells Bing, Yandex and the other IndexNow engines which URLs changed. Run after a deploy, with the changed URLs only:
//
//   npm run indexnow -- https://seoagentmcp.com/blog/new-post/
//   npm run indexnow -- --all                 # every URL in the built sitemap, e.g. after a site-wide change
//   npm run indexnow -- --dry-run
//
// The key is public by design: IndexNow checks it against public/<key>.txt on the live site.
import { readdirSync, readFileSync } from 'node:fs';

const host = 'seoagentmcp.com';
const key = '2b1134bbfbed14e55efd6459f9f4cd9d';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
let urls = args.filter((a) => a.startsWith('https://'));
// Bing asks for changed URLs only; resending the whole sitemap every day can get the site's submissions ignored.
if (!urls.length && !args.includes('--all'))
  throw new Error('pass the changed URLs, or --all after a site-wide change');
if (!urls.length) {
  const dist = new URL('../dist/', import.meta.url);
  urls = readdirSync(dist)
    .filter((f) => /^sitemap-\d+\.xml$/.test(f))
    .flatMap((f) =>
      [...readFileSync(new URL(f, dist), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]),
    );
}
if (!urls.length) throw new Error('no URLs: build the site first or pass them as arguments');

const body = { host, key, keyLocation: `https://${host}/${key}.txt`, urlList: urls };
if (dry) {
  console.log(JSON.stringify(body, null, 2));
} else {
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
  console.log(`IndexNow: ${res.status} ${res.statusText} for ${urls.length} URLs`);
  if (!res.ok && res.status !== 202) process.exit(1);
}
