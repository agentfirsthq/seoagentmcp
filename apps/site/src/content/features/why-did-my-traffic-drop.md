---
order: 1
title: 'Why did my website traffic drop? 12 causes to check'
h1: Why did my website traffic drop?
description: 'Traffic drops have 12 causes: your own change, a Google update, lost rankings, lower CTR or demand, deindexing, AI answers and more. How to tell which one.'
eyebrow: Explain a drop
answer: 'Almost every organic traffic drop has one of <strong>12 causes</strong>: your own change, a Google update, lost rankings, a lower click-through rate at the same position, lower demand, pages leaving the index, technical errors, a sitewide drop, seasonality, a shift in the query mix, AI answers taking the click, or AI crawlers blocked. seoagentmcp checks each one against your <a href="https://search.google.com/search-console/about">Search Console</a> and analytics data and returns the causes it confirmed, with evidence and a confidence score.'
card: Your agent checks 12 causes against your data and names the one that matches, with the day it started.
demo:
  q: Why did clicks to /pricing drop last week?
  a: 'Clicks to /pricing fell <em>23%</em> after its title changed on Nov 12. The average position held at 3.1, so the drop is CTR, not ranking.'
  next: Restore the old title, then log the change
faq:
  - q: How do I find out why my Google traffic dropped?
    a: Compare the drop with the dates of Google updates, then split it into impressions, position and click-through rate in Search Console. Impressions down means demand or indexing, position down means rankings, CTR down at the same position means the snippet or an AI Overview. seoagentmcp runs these checks for you and names the cause.
  - q: How long after a drop can I see the cause?
    a: Search Console data arrives with a delay of about 2 to 3 days, so a drop that started on Monday is visible by Wednesday or Thursday. seoagentmcp syncs new data every hour and flags drops with a z-score of 2 or more against the site's normal range.
  - q: Can a drop have more than one cause?
    a: Yes. seoagentmcp returns up to 3 confirmed causes ranked by confidence and share of the lost clicks, plus the list of causes it checked and ruled out.
  - q: Is a sitewide drop different from a page drop?
    a: Yes. If the whole site fell by the same share as the page, the cause is sitewide (an update, seasonality or tracking), not something on that page. seoagentmcp compares every page with a forecast built from the rest of the site.
related: [did-my-seo-change-work, page-not-indexed, search-traffic-alerts]
---

## The 12 causes, and the data that proves each one

| Cause | What it looks like | Data that confirms it |
|---|---|---|
| Your own change | The drop starts 3 to 21 days after an edit or deploy | The change log your agent writes |
| Google update | Many pages move in the same few days | Start date within ±3 days of an update on the [Google Search Status Dashboard](https://status.search.google.com/) |
| Lost rankings | Position falls by 2 or more on the page's top queries, impressions hold | Search Console queries by page |
| Lower CTR | Same position, fewer clicks | CTR by query and a title or description change |
| Lower demand | Impressions fall at every position | Impressions by query over 16 months of Search Console history |
| Dropped from the index | The page is no longer indexed, or Google picked another canonical | [URL Inspection](https://support.google.com/webmasters/answer/9012289) |
| Technical errors | 404, a redirect, a robots.txt rule | Daily checks of title, canonical and robots on important pages |
| Sitewide drop | The whole site fell by about the same share as the page | Every page compared with the rest of the site |
| Seasonality | Same dip in the same weeks last year | 16 months of Search Console history |
| Query mix shift | Total clicks fell because traffic moved from high-click queries to low-click ones | Clicks and impressions by query, before and after |
| AI answers shift | CTR fell at the same position while AI assistants send more visits | CTR by query next to AI assistant visits in GA4 or Umami, with an [AI Overview](https://developers.google.com/search/docs/appearance/ai-features) on the query |
| AI crawlers blocked | AI assistants stopped visiting the site | AI crawler visits in Cloudflare and the robots.txt rules |

Search Console covers most of these checks. The change log fills in as your agent records edits, and the AI checks use your analytics and Cloudflare data.

## How seoagentmcp works through a drop

1. **Find the drop.** Every day it compares clicks with the site's normal range and flags moves with a z-score of 2 or more.
2. **Split it.** The change in clicks is split into impressions, position and CTR at the same position.
3. **Compare with the rest of the site.** The page is compared with a forecast built from the rest of the site, so a sitewide dip is not blamed on one page.
4. **Run every check.** Each cause above is tested in parallel. The answer lists the top 3 with evidence and the ones that were ruled out.
5. **Suggest the next step.** For your own change it suggests a rollback; for an indexing problem it shows the URL Inspection result.

Google's own guide, [Debugging drops in Search traffic](https://developers.google.com/search/docs/monitor-debug/debugging-search-traffic-drops), describes the same split by cause. seoagentmcp does it on your data without you opening a report.

## What you need connected

Search Console is enough for most of the 12 checks. The change log fills in as your agent records edits. Analytics (GA4 or Umami) and Cloudflare feed the AI checks. GA4 also adds behavior and conversions next to clicks, so you can see whether the lost visits mattered.
