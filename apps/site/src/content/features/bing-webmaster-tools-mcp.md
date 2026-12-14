---
order: 11
title: 'Bing Webmaster Tools MCP for Claude, ChatGPT, Cursor'
h1: Is there a Bing Webmaster Tools MCP server?
description: 'An open source MCP server that reads Bing Webmaster Tools: Bing clicks and position per page, crawl errors and pages in the Bing index, next to Google Search Console.'
eyebrow: Bing Webmaster MCP
answer: 'Yes. seoagentmcp is an open source <a href="https://modelcontextprotocol.io/">MCP</a> server that reads <a href="https://learn.microsoft.com/en-us/bingwebmaster/">Bing Webmaster Tools</a> with one API key. Your agent gets Bing clicks and impressions for the last 28 days against the 28 before, clicks and position per page, and crawl health: <strong>pages in the Bing index</strong>, crawled pages, crawl errors and fetches blocked by robots.txt. Bing data sits next to Google Search Console for the same pages.'
card: Bing clicks, pages and crawl health next to Search Console, in Claude, ChatGPT or Cursor.
demo:
  q: Is Bing indexing my new pages?
  a: 'Bing has <strong>41 pages</strong> of acme.com in its index, up from 18 a month ago. Crawl errors are at zero, and 3 pages are blocked by robots.txt.'
  next: Which pages are blocked?
faq:
  - q: Why watch Bing if most clicks come from Google?
    a: Bing keeps its own index, and Bing, Copilot and other tools that search with Bing can only show pages that are in it. A new site often sits in Google weeks before Bing crawls it, so pages in the Bing index is worth checking on its own.
  - q: How do I connect Bing Webmaster Tools?
    a: Create an API key in Bing Webmaster Tools under Settings, API access. Your agent opens a page in your install where you paste the key; it is never typed into chat. Every site verified in that Bing account is linked by host.
  - q: How much Bing history do I get?
    a: Whatever the Bing Webmaster API returns for your site. seoagentmcp stores it in your own Cloudflare D1 database and adds a new day every day, so the history keeps growing.
  - q: Can seoagentmcp submit URLs to Bing?
    a: Through IndexNow, yes. Serve an IndexNow key file at the site root, save the same key in seoagentmcp, and it sends new, changed and removed sitemap URLs once a day. The Bing Webmaster API itself is used read-only.
updated: '2026-12-14'
related: [google-search-console-mcp, google-analytics-mcp, best-seo-mcp-servers]
---

## What your agent gets from Bing

| Data | What your agent sees | Tool |
|---|---|---|
| Site totals | Bing clicks and impressions, last 28 days against the 28 before, with the change in percent | `get_summary` |
| Pages | Clicks, impressions, change and average position for one page, from Bing's weekly page rows | `get_page` |
| Crawl | Pages in the Bing index on the latest day, plus crawled pages, crawl errors and fetches blocked by robots.txt summed over 28 days | `get_summary` |

seoagentmcp reads the [Bing Webmaster API](https://learn.microsoft.com/en-us/bingwebmaster/getting-access) every day and stores the rows in your own Cloudflare D1 database.

## Bing Webmaster MCP servers compared

Microsoft does not publish its own MCP server for Bing Webmaster Tools. The open source ones wrap the Bing API on your machine:

| | [isiahw1/mcp-server-bing-webmaster](https://github.com/isiahw1/mcp-server-bing-webmaster) | [zizzfizzix/mcp-server-bwt](https://github.com/zizzfizzix/mcp-server-bwt) | [ncosentino/bing-webmaster-mcp](https://github.com/ncosentino/bing-webmaster-mcp) | seoagentmcp |
|---|---|---|---|---|
| Tools | 50 | 62 | 55 | 38, across all sources |
| Runs | Your machine (npx or Python) | Your machine (uvx) | Your machine (native binary) | Your Cloudflare account |
| Sources | Bing only | Bing only | Bing only | Bing, Search Console, GA4, Umami, Cloudflare, Chrome UX Report |
| Stores history | No | No | No | Yes, in your D1 database |
| Submits URLs | Yes, on request | Yes, on request | Yes, on request | Sitemap changes through IndexNow, once a day, with your key |

Checked on December 14, 2026 in each project's README. A raw API server is the better pick if you want every Bing endpoint, such as keyword research or submitting a URL on demand. seoagentmcp is for watching Bing next to Google without asking for it.

## Bing next to Google, page by page

A site in seoagentmcp is one domain with every source attached. Bing rows line up with Search Console rows by path, so your agent can answer questions neither tool answers alone:

- Does this page get more clicks from Bing or from Google?
- Did a page fall in both engines, or only in Google?
- Does Bing have as many of my pages in its index as Google?

## What your agent can ask

- How many of my pages are in the Bing index this week?
- Did crawl errors go up after the last deploy?
- Is /pricing getting more Bing clicks since the title change?

## Setup

1. [Deploy seoagentmcp](https://docs.seoagentmcp.com/install) to your Cloudflare account.
2. Ask your agent to connect Bing. It opens a page in your install where you paste the Bing API key.
3. The first collection loads the history the API returns; after that a new day arrives every day.

Bing works alone or together with [Search Console, GA4, Umami and Cloudflare](/integrations/).
