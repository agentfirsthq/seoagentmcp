// Cloudflare Workers static assets: the worker runs before the assets and adds the Markdown twins (negotiate.mjs).
// wrangler.jsonc: "main": "./worker.js", "assets": { "directory": "./dist", "binding": "ASSETS",
//   "run_worker_first": ["/*", "!/_astro/*"] }
// A site that already has a worker calls serveWithMarkdown(request, (r) => env.ASSETS.fetch(r)) where it fetches
// the assets.

import { serveWithMarkdown } from './scripts/ai/negotiate.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === 'www.seoagentmcp.com' || url.protocol === 'http:') {
      url.hostname = 'seoagentmcp.com';
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    const res = await serveWithMarkdown(request, (r) => env.ASSETS.fetch(r));
    // Assets answer /page with a temporary 307 to /page/; search engines should see the slash URL as permanent.
    if (res.status === 307) {
      const to = res.headers.get('location');
      if (to) return Response.redirect(new URL(to, url).toString(), 301);
    }
    return res;
  },
};
