---
order: 6
title: 'How do I keep Search Console data longer than 16 months?'
h1: How do I keep Google Search Console data longer than 16 months?
description: 'Search Console keeps 16 months of data. seoagentmcp loads all 16 months on day one and saves every new day, so your history keeps growing past the limit.'
eyebrow: Search history
answer: 'Google Search Console keeps <strong>16 months</strong> of performance data and drops older days for good. To keep more, you have to export each day before it expires. seoagentmcp loads all 16 months when you connect a site and saves every new day after that, so your agent can compare this year with any earlier year.'
card: Google keeps 16 months. seoagentmcp imports all of it on day one and saves every day after.
demo:
  q: Is this November dip normal for us?
  a: 'Yes. Clicks fell <strong>11%</strong> in the same two weeks last year and the year before, then recovered by early December.'
  next: No action needed
faq:
  - q: How far back does Google Search Console data go?
    a: 16 months in the Performance report and the API. Older data is deleted and can not be restored, which is why it needs to be saved before it expires.
  - q: Can I export more than 16 months from Search Console?
    a: Not after the fact. You can only keep what was saved while it was still available, through the API, the Looker Studio connector or the BigQuery bulk export.
  - q: Do I need BigQuery to keep Search Console history?
    a: No. Bulk export to BigQuery works, but it needs a Google Cloud project and billing. seoagentmcp saves the same daily data in your own Cloudflare D1 database and makes it available to your agent.
  - q: What does seoagentmcp save?
    a: Clicks, impressions, CTR and position by day, page and query, plus index status for important pages. GA4 data is saved the same way when connected.
related: [google-search-console-mcp, why-did-my-traffic-drop, integrations]
---

## Ways to keep Search Console data

| Method | Setup | Rows | Your agent can use it |
|---|---|---|---|
| Performance report export | Manual, each time | Up to 1,000 rows in the UI | No |
| [Search Console API](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) | A script and a Google Cloud project | Up to 50,000 rows a day per site | Only through your script |
| [Bulk export to BigQuery](https://support.google.com/webmasters/answer/12918484) | Google Cloud project with billing | All rows | Through SQL |
| seoagentmcp | One-click deploy, sign in with Google | By day, page and query | Yes, directly |

The 16-month limit is described in Google's [Performance report help](https://support.google.com/webmasters/answer/7576553).

## Why history matters for answers

Two checks need more than a few weeks of data. Seasonality compares a drop with the same weeks a year earlier. A drop that repeats every November is not a problem to fix. Fading pages compare a page with its own peak, which can be months back. Both work from day one because the 16 months load when you connect.

## What happens on day one

1. You paste one prompt into your agent. It signs you in with Google (read-only Search Console access) and adds the sites.
2. seoagentmcp loads 16 months of history for each one. The agent can ask questions while it loads; answers note which days are still missing.
3. From then on it collects every new day. Search Console data arrives with a 2 to 3 day delay.
