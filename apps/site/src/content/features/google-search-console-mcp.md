---
order: 5
title: 'Google Search Console MCP for Claude, ChatGPT, Cursor'
h1: Is there a Google Search Console MCP server for Claude and ChatGPT?
description: 'An open source Search Console MCP server on your own Cloudflare account. Paste its URL into Claude, ChatGPT or Cursor and get 16 months of search data.'
eyebrow: Search Console MCP
answer: 'Yes. seoagentmcp is an open source <a href="https://modelcontextprotocol.io/">MCP</a> server for Google Search Console. You deploy it to your own Cloudflare account, paste its URL into Claude, ChatGPT or Cursor, and your agent can ask about clicks, rankings and indexing across all your sites. It loads <strong>16 months</strong> of history on day one and adds analysis that raw API servers do not: why traffic dropped, what to fix first and whether a fix worked.'
card: Open source, on your Cloudflare account. One URL to paste into Claude, ChatGPT or Cursor.
demo:
  q: Which of my sites lost the most clicks this week?
  a: 'acme.com lost <strong>412 clicks</strong> (−9%), almost all on /pricing after a title change. Your other 6 sites are within their normal range.'
  next: Explain the drop on acme.com
faq:
  - q: How do I connect Search Console to Claude?
    a: Deploy seoagentmcp to your Cloudflare account with one click, open the install and press Make it mine, then paste one prompt into your agent. The agent signs you in with Google, adds your sites and loads 16 months of history. Add your own install URL, such as https://seo.yourdomain.com/mcp, as a connector in Claude. Setup takes about 5 minutes.
  - q: Does it work with ChatGPT and Cursor too?
    a: Yes. Any client that supports remote MCP servers can connect with your install URL, including Claude, ChatGPT, Cursor, Claude Code and Windsurf.
  - q: How is this different from other open source Search Console MCP servers?
    a: Most pass your agent raw API rows and run on your laptop. seoagentmcp is open source too, but it runs on your Cloudflare account around the clock, keeps history beyond 16 months, combines Search Console with GA4, Bing, Umami and Cloudflare, and answers questions like why a page dropped with evidence.
  - q: Can my agent change anything in Search Console?
    a: No. Access is read-only. seoagentmcp never edits your site, your Search Console settings or your analytics.
related: [search-console-history, why-did-my-traffic-drop, seo-for-agencies]
---

## Raw API server or seoagentmcp

| | Open-source GSC MCP servers | seoagentmcp |
|---|---|---|
| Setup | Your own Google Cloud project and credentials | One-click deploy, Make it mine, paste one prompt, sign in with Google |
| Hosting | Runs on your machine | Runs on your Cloudflare account, always on |
| History | What the API returns, up to 16 months | 16 months on day one, kept beyond that |
| Other sources | Search Console only | GA4, Bing, Umami, Cloudflare, Chrome UX Report, DataForSEO and treg.to |
| Analysis | Raw rows | Drop causes, ranked tasks, day 14 and day 28 verdicts |
| Many sites | One property per call | Ask across all your sites at once |
| Price | Free | Free and open source; runs on your own Cloudflare account |

If you only need to pull a report now and then, a local server is enough. seoagentmcp is for people who want their agent to watch the site and act on it. Your data stays in your own Cloudflare D1 database.

## What your agent can ask

- How is my site doing this week? Only changes that matter, nothing else.
- Why did clicks to this page drop?
- What should I fix first?
- Did last week's title change work?
- Which important pages are not indexed?

## Sites by name, not by ID

Your agent passes a domain like `acme.com`, not an opaque project ID. `sc-domain:acme.com` and `https://www.acme.com/` are merged into one site. A key can be tied to one site, so in that site's repository the agent does not need to name it at all. If the site is unclear, the server answers with the list of sites instead of guessing.

The [Search Console API](https://developers.google.com/webmaster-tools) is free and is the data source; seoagentmcp reads it with the read-only access you grant when you sign in with Google (or to a service account, if you use one instead).
