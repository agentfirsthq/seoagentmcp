---
order: 9
title: 'Integrations: Search Console, GA4, Bing, Umami, Cloudflare'
h1: Which data sources does seoagentmcp connect?
description: 'Search Console, GA4, Bing Webmaster Tools, Umami, Cloudflare and Chrome UX Report in one place, plus DataForSEO or treg.to market data on your own key.'
eyebrow: Integrations
answer: 'seoagentmcp connects <strong>Google Search Console, GA4, Bing Webmaster Tools, Umami, Cloudflare and the Chrome UX Report</strong>. Market data such as search volumes and SERP snapshots comes from DataForSEO or treg.to on your own key, charged at provider prices with no markup and the cost shown before each call. All access is read-only.'
card: Search Console, GA4, Bing, Umami, Cloudflare and Chrome UX Report, all connected.
demo:
  q: Did the drop on /pricing cost us signups?
  a: 'Yes. Search clicks fell 23%, and GA4 shows signups from that page down from <strong>58 to 41</strong> over the same two weeks.'
  next: Restore the old title
faq:
  - q: Do I need GA4 to use seoagentmcp?
    a: No. Search Console alone covers drops, tasks, verdicts and indexing. GA4 adds what happened after the click, such as engagement, conversions and visits from AI assistants.
  - q: Does seoagentmcp work with Plausible, PostHog or Matomo?
    a: No. Umami is the supported alternative to GA4. The code is open source, so other analytics tools can be added as connectors.
  - q: Can I connect two analytics tools to one site?
    a: Yes. Each source is stored separately, so GA4 and Umami can run side by side without overwriting each other.
  - q: Do paid data calls cost extra?
    a: Only if you add a DataForSEO or treg.to key. Calls are billed by the provider to your own account with no markup. treg.to is a gateway to thousands of paid APIs, with one key and no subscription. The price is shown before each call, your agent passes a spending limit, you set a daily spend limit, and repeated calls come from cache.
related: [ai-visibility, google-search-console-mcp, seo-for-agencies]
---

## Sources and setup

| Source | What it adds | Connect with |
|---|---|---|
| [Google Search Console](https://search.google.com/search-console/about) | Clicks, impressions, position, CTR, index status. 16 months on day one | Sign in with Google (read-only), or a service account added in Search Console |
| [Google Analytics 4](https://developers.google.com/analytics/devguides/reporting/data/v1) | Users, engagement, conversions, AI referrals by page. 16 months on day one | A Google service account added on the GA4 property |
| [Bing Webmaster Tools](https://learn.microsoft.com/en-us/bingwebmaster/) | Bing clicks and queries, crawl data, Copilot citations | API key |
| [Umami](https://umami.is/docs/api) | Visits and referrers, including AI assistants | Instance URL and token |
| [Cloudflare](https://developers.cloudflare.com/analytics/) | Traffic and AI crawler visits by path | Token with Analytics Read |
| [Chrome UX Report](https://developer.chrome.com/docs/crux) | Core Web Vitals for the site and top pages, weekly | Nothing to set up |
| [DataForSEO](https://dataforseo.com/) or [treg.to](https://treg.to/) | Search volumes, SERP snapshots, AI Overview presence | Your own key, paid per call at provider prices |

Keys and tokens for these sources are typed into a page in your install, never into chat.

## One site, many sources

A site in seoagentmcp is one domain with its hosts (www, blog, app) and every source attached to it. GA4 and Bing attach to the site by host, so you connect once and the data lines up by page. App subdomains count for analytics only, not for search.

## What we do not connect

No revenue or MRR data, no app store data, no ad platforms. seoagentmcp never writes to any source, and it runs on your own Cloudflare account, so your data stays in your D1 database.

Visits from AI assistants and crawlers are covered on the [AI visibility page](/ai-visibility/).
