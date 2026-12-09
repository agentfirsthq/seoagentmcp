---
title: 'Impressions up, clicks down in Search Console: why'
h1: 'Search Console impressions up, clicks down: five causes'
description: 'Impressions grow while clicks fall: AI Overviews, new low-ranking queries, lost top positions, snippet changes or the num=100 cleanup. How to check each.'
answer: 'Impressions up and clicks down usually means your pages show up more often in places people don’t click: <strong>AI Overviews</strong>, <strong>AI Mode</strong> and low positions on new queries. With an AI Overview on the page, the top result gets a <strong>34.5% lower CTR</strong> (<a href="https://ahrefs.com/blog/ai-overviews-reduce-clicks/">Ahrefs, 300,000 keywords</a>). Split the change by query and position before you fix anything.'
card: 'Five reasons impressions grow while clicks fall, what each one looks like in Search Console, and a 10-minute check to find yours.'
cover: ../../assets/blog/impressions-up-clicks-down/cover.png
published: 2026-12-08
updated: 2026-12-08
figureCaption: 'Clicks to the top-ranking page for the same number of searches, with and without an AI Overview. Ahrefs, 300,000 informational keywords.'
sources:
  - title: 'Ahrefs: AI Overviews reduce clicks by 34.5%'
    url: https://ahrefs.com/blog/ai-overviews-reduce-clicks/
    checked: 2026-12-08
  - title: 'Pew Research Center: Google users are less likely to click on links when an AI summary appears (July 2025)'
    url: https://www.pewresearch.org/short-reads/2025/07/22/google-users-are-less-likely-to-click-on-links-when-an-ai-summary-appears-in-the-results/
    checked: 2026-12-08
  - title: 'Search Console Help: What are impressions, position, and clicks? (AI Mode and AI Overviews)'
    url: https://support.google.com/webmasters/answer/7042828
    checked: 2026-12-08
  - title: 'Google Search Central blog: Search Generative AI performance reports in Search Console (June 2026)'
    url: https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports
    checked: 2026-12-08
  - title: 'Search Engine Roundtable: Search Console impressions drop after Google blocks num=100'
    url: https://www.seroundtable.com/google-search-console-data-num-block-40143.html
    checked: 2026-12-08
  - title: 'Search Console Help: Generative AI performance report (Search)'
    url: https://support.google.com/webmasters/answer/16984139
    checked: 2026-12-08
faq:
  - q: Is impressions up and clicks down a bad sign?
    a: 'Not always. If the new impressions come from queries where you rank on page two, clicks on your main queries can be flat while the site total CTR drops. It is a bad sign when clicks fall on the same queries and pages that used to bring them.'
  - q: Does Search Console count AI Overview impressions?
    a: 'Yes. A link in an AI Overview counts as an impression, and the whole AI Overview takes one position, so every link in it gets the same position. AI Mode is counted in the same Performance report, and a follow-up question in AI Mode counts as a new query.'
  - q: Can I see AI Overview traffic separately in Search Console?
    a: 'Partly. The Generative AI performance report, rolled out to all sites on August 31, 2026, shows impressions in AI Overviews, AI Mode and Discover by page, country, device and date. Since December 1, 2026 it also shows clicks and CTR from AI features.'
  - q: Why did my impressions drop and average position improve in September 2025?
    a: 'Around September 12, 2025 Google stopped supporting the num=100 parameter that rank trackers used to load 100 results at once. Their impressions disappeared from Search Console: in one study of about 320 properties, 87.7% lost impressions. Clicks did not change, because bots never clicked.'
related: [why-did-my-traffic-drop, ai-visibility, search-traffic-alerts]
---

## What does impressions up, clicks down mean?

Your click-through rate fell. A worked example: impressions grow from 40,000 to 56,000 (+40%) and clicks fall from 1,200 to 1,080 (−10%). CTR drops from 3.0% to 1.93%, a 36% fall, even though traffic lost only one click in ten.

The site total hides where it happened. A 36% CTR drop can be one page that lost its top spot, or a thousand new queries on page two that nobody scrolls to. The fix is different for each, so the first step is always to split the change.

## The five causes, and what each looks like

| Cause | Impressions | Clicks | Average position | How to confirm |
|---|---|---|---|---|
| AI Overview or AI Mode on your queries | Up or flat | Down on the same queries | Flat or better | Same query, same position, lower CTR; page listed in the Generative AI report |
| New queries at low positions | Up | Flat | Worse | New queries with position above 10 and almost no clicks |
| Lost top positions on main queries | Flat | Down | Worse on those queries | Filter by your top 20 queries, compare position |
| Title or snippet changed | Flat | Down | Flat | One page, same position, CTR drop after an edit or a rewrite by Google |
| num=100 cleanup (comparisons across September 2025) | Down | Flat | Better | The break starts around September 10–12, 2025, mostly on desktop |

### 1. AI Overviews and AI Mode

When an AI Overview sits above the results, people read the answer and leave. Ahrefs measured a 34.5% lower CTR for the top-ranking page on 300,000 informational keywords. Pew Research found that people clicked a result on 8% of Google visits with an AI summary and on 15% without one, and clicked a link inside the summary on 1%.

Search Console makes this harder to see. An AI Overview takes one position, and every link in it gets that position ([Search Console Help](https://support.google.com/webmasters/answer/7042828)). If you are cited in an Overview at the top, your average position can improve while clicks fall.

### 2. New queries at low positions

A new page or a fresh topic can bring thousands of impressions on queries where you rank 15th or 40th. Those impressions count, the clicks don’t come, and the site CTR drops. This is often good news: it is where the next traffic comes from once those pages move up.

### 3. Lost positions on queries that paid

The impressions total can stay flat while a few money queries drop from position 2 to 6. Clicks fall hard, because most clicks go to the first few results. Look at your top queries by clicks for the previous period, not the current one, or the ones you lost won’t show up.

### 4. A different title or snippet

Google rewrites titles and descriptions, and your own edits change them too. Same query, same position, lower CTR after a known date is the pattern. Search for the page in an incognito window to see what people see.

### 5. The num=100 cleanup in September 2025

Rank trackers loaded 100 results per page with the `&num=100` parameter, and their bots inflated desktop impressions for years. Google stopped supporting it around September 12, 2025. In a study of about 320 properties, 87.7% lost impressions and 77.6% lost unique ranking queries ([SER](https://www.seroundtable.com/google-search-console-data-num-block-40143.html)). Any comparison that crosses that date shows impressions down and position up with no real change in traffic.

## How to find your cause in 10 minutes

1. Compare two periods of equal length, at least 3 days old, and switch the chart to clicks, impressions and position together.
2. Open Queries and sort by clicks for the previous period. If the top 20 lost clicks at a stable position, it is cause 1 or 4. If their position dropped, it is cause 3.
3. Filter by position above 10. If most new impressions sit there, it is cause 2.
4. Open the Generative AI performance report and check whether the pages that lost clicks are listed there.
5. If the comparison crosses September 2025, move the start after September 15, 2025 and look again.

## How seoagentmcp handles this

The agent pulls both periods from Search Console with every query row the API returns, splits the change by query, page and position, and names the cause with the numbers behind it. The fix becomes a task. When the agent ships it, the change is logged, and on day 14 and day 28 you get a verdict: helped, hurt, no effect or inconclusive, compared with the rest of the site. See [why your traffic dropped](/why-did-my-traffic-drop/) for the full breakdown.
