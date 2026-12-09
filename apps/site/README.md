# seoagentmcp.com

Marketing site: Astro 7 with React islands, served as static assets by a Cloudflare Worker.

```bash
pnpm --filter @seoagentmcp/site dev      # http://localhost:4321
pnpm --filter @seoagentmcp/site build    # dist/ plus index.md twins
pnpm --filter @seoagentmcp/site test     # markdown twin and Accept negotiation tests
pnpm --filter @seoagentmcp/site deploy   # build, then npx wrangler deploy
```

- Pages live in `src/pages/`, sections in `src/components/`, FAQ and JSON-LD data in `src/data/`.
- `scripts/ai/build-markdown.mjs` writes `<page>/index.md` from each page's `<main>` after the build. Mark live or decorative elements with `data-md="skip"`.
- `worker.js` serves the Markdown twin when a request asks for `text/markdown` and adds `Link` and `Vary: Accept` headers.
- Roadmap features carry a "Soon" or "Rolling out" chip (Bing, Umami, Cloudflare, AI visibility, share-link dashboards). Remove the chip when the feature ships, and grep `src` and `public/llms.txt` for the old wording.
- wrangler is not a devDependency (the workspace release-age policy blocks the current version), so deploy runs it through npx.
