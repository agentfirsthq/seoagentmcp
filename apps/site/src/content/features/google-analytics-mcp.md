---
order: 12
title: 'Google Analytics (GA4) MCP server for Claude, ChatGPT, Cursor'
h1: Is there a GA4 MCP server that joins analytics with Search Console?
description: 'An open source MCP server that reads GA4 next to Search Console: views, sessions, engagement rate, key events and AI assistant visits for each page.'
eyebrow: GA4 MCP
answer: 'Yes. Google publishes google-analytics-mcp for GA4 reports alone. seoagentmcp is an open source <a href="https://modelcontextprotocol.io/">MCP</a> server that reads <a href="https://developers.google.com/analytics/devguides/reporting/data/v1">GA4</a> next to Google Search Console. For each page your agent sees search clicks and what happened after the click: views, sessions, engagement rate and key events. It loads <strong>16 months</strong> of GA4 history on day one and counts visits from ChatGPT, Perplexity, Gemini and Copilot.'
card: GA4 views, engagement and key events next to Search Console clicks, page by page.
demo:
  q: Did the drop on /pricing cost us signups?
  a: 'Yes. Search clicks fell 23%, and GA4 shows key events from that page down from <strong>58 to 41</strong> over the same 28 days.'
  next: Restore the old title
faq:
  - q: Does Google have an official GA4 MCP server?
    a: Yes. Google publishes the open source google-analytics-mcp (Apache-2.0). It runs on your machine or on your own server and passes GA4 reports to your agent. It covers GA4 only. seoagentmcp runs on your Cloudflare account and joins GA4 with Search Console, Bing and Cloudflare for the same pages.
  - q: How do I connect GA4?
    a: Ask your agent to connect GA4. It opens a page in your install where you grant read-only access with the Google account that sees your GA4 properties. A service account added as a Viewer on the property works too. The web stream for your domain is linked to the site by host.
  - q: Which GA4 numbers does seoagentmcp store?
    a: Per page and day, active users, sessions, engaged sessions, views and key events, plus sessions by landing page for each search engine and AI assistant. Paid traffic is left out.
  - q: Can I use Umami instead of GA4?
    a: Yes. Umami gives the same views and visits from AI assistants. You can connect both and each is stored separately; your agent reads the one with fresh rows, GA4 first, so the two counters never add up.
updated: '2026-12-14'
related: [google-search-console-mcp, bing-webmaster-tools-mcp, best-seo-mcp-servers]
---

## What your agent gets from GA4

| Data | What your agent sees | Tool |
|---|---|---|
| Site totals | Views and key events, last 28 days against the 28 before | `get_summary` |
| One page | Views, sessions, engagement rate and key events, next to the page's search clicks | `get_page` |
| AI assistants | Sessions from ChatGPT, Perplexity, Gemini, Copilot and other assistants, by landing page | `get_page` |

seoagentmcp reads the [GA4 Data API](https://developers.google.com/analytics/devguides/reporting/data/v1) one day at a time and stores the rows in your own Cloudflare D1 database. GA4 keeps processing a day for up to 48 hours, so a day is read as final two days later.

## GA4 MCP servers compared

| | [Google's google-analytics-mcp](https://github.com/googleanalytics/google-analytics-mcp) | [surendranb/google-analytics-mcp](https://github.com/surendranb/google-analytics-mcp) | seoagentmcp |
|---|---|---|---|
| Who makes it | Google | Independent developer | agentfirsthq |
| License | Apache-2.0 | MIT | MIT |
| Runs | Your machine, or your own HTTP server | Your machine | Your Cloudflare account, always on |
| Sources | GA4 only | GA4 only | GA4, Search Console, Bing, Umami, Cloudflare, Chrome UX Report |
| History | What the GA4 API returns per call | What the GA4 API returns per call | 16 months on day one, stored in your D1 database |
| Writes to GA4 | Annotations, custom dimensions and key events, behind `--allow-write` | No | No, read-only |

Checked on December 14, 2026 in each project's README. Google's [developer page](https://developers.google.com/analytics/devguides/MCP) describes the read-only tools; the write tools are in the README.

## Search clicks and what came after

Search Console tells you how many people clicked. GA4 tells you whether they stayed and converted. With both on the same page, your agent can answer:

- Did the pages that lost clicks also lose key events?
- Which pages get search clicks but a low engagement rate?
- Did last week's title change bring more signups, or only more clicks?
- Which pages does ChatGPT send people to?

## Visits from AI assistants

GA4 records the source of each session, such as chatgpt.com or perplexity.ai, from the referrer or a `utm_source` tag on the link. seoagentmcp groups those sources by assistant and by landing page, so your agent can tell which pages AI answers send people to. The [AI visibility page](/ai-visibility/) adds crawler visits and answers that name your site.

## Setup

1. [Deploy seoagentmcp](https://docs.seoagentmcp.com/install) to your Cloudflare account.
2. Ask your agent to connect GA4 and grant read-only access with Google on the page it opens.
3. The first collection loads 16 months of GA4 history; after that a new day arrives every day.
