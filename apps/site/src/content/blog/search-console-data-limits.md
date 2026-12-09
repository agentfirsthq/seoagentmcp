---
title: 'Search Console data limits: rows, API quotas, freshness'
h1: Google Search Console data limits, with the number and source for each
description: 'Search Console limits in one table: 1,000 rows in the UI, 25,000 per API request, 50,000 a day, a 2 to 3 day delay, 2,000 URL inspections a day.'
answer: 'Search Console shows at most <strong>1,000 rows</strong> in the Performance report and its export. The <a href="https://developers.google.com/webmaster-tools/v1/searchanalytics/query">Search Analytics API</a> returns up to <strong>25,000 rows per request</strong> and stops at about <strong>50,000 rows a day</strong> for each site and search type. Queries used by too few people are hidden as anonymized. Bulk export to BigQuery has no row limit but starts from the day you turn it on.'
card: 'Rows, API quotas, anonymized queries, data delay and URL Inspection limits, each with the number and Google’s source.'
cover: ../../assets/blog/search-console-data-limits/cover.png
published: 2026-11-21
updated: 2026-11-21
figureCaption: 'How many rows of query and page data you can get per site and search type.'
sources:
  - title: 'Google Search Central blog: A deep dive into Search Console performance data filtering and limits (2022)'
    url: https://developers.google.com/search/blog/2022/10/performance-data-deep-dive
    checked: 2026-11-21
  - title: 'Search Console API: Search Analytics query reference'
    url: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
    checked: 2026-11-21
  - title: 'Search Console API: Getting all your data'
    url: https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data
    checked: 2026-11-21
  - title: 'Search Console API: Usage limits'
    url: https://developers.google.com/webmaster-tools/limits
    checked: 2026-11-21
  - title: 'Search Console Help: Anonymized queries in the Performance report'
    url: https://support.google.com/webmasters/answer/17011259
    checked: 2026-11-21
  - title: 'Search Console Help: Bulk data export tables'
    url: https://support.google.com/webmasters/answer/12918484
    checked: 2026-11-21
  - title: 'Search Console Help: Set up a bulk data export'
    url: https://support.google.com/webmasters/answer/12917675
    checked: 2026-11-21
  - title: 'Google Search Central blog: Bulk data export (2023)'
    url: https://developers.google.com/search/blog/2023/02/bulk-data-export
    checked: 2026-11-21
  - title: 'Google Search Central blog: Recent data in Search Console (2024)'
    url: https://developers.google.com/search/blog/2024/12/recent-data-search-console
    checked: 2026-11-21
  - title: 'Google Search Central blog: Hourly data in the Search Analytics API (2025)'
    url: https://developers.google.com/search/blog/2025/04/san-hourly-data
    checked: 2026-11-21
  - title: 'Search Console Help: Page indexing report'
    url: https://support.google.com/webmasters/answer/7440203
    checked: 2026-11-21
  - title: 'Search Console Help: Add or remove users'
    url: https://support.google.com/webmasters/answer/7687615
    checked: 2026-11-21
faq:
  - q: Why does Search Console only show 1,000 rows?
    a: 'The Performance report and its export are capped at 1,000 rows of queries or pages. To get more, use the Search Analytics API (up to 25,000 rows per request, paged with startRow) or bulk export to BigQuery, which has no daily row limit.'
  - q: Why don’t the query rows add up to the total clicks?
    a: 'Queries that were not issued by more than a few dozen users over two to three months are anonymized: they count in the chart totals but never appear as rows. The rows are also capped, so long-tail queries past the limit are missing too.'
  - q: How long does Search Console data take to appear?
    a: 'Final data typically arrives after 2 to 3 days. The 24-hour view shows fresh data with a delay of a few hours, and the API returns hourly data for up to 10 days back.'
  - q: How many URLs can I inspect per day with the API?
    a: 'The URL Inspection API allows 2,000 requests a day and 600 a minute for each site.'
related: [google-search-console-mcp, search-console-history, page-not-indexed]
---

## How many rows can I get from Search Console?

It depends on where you read the data. The interface is the tightest limit, and the API is the one most tools use.

| Where | Limit | Source |
|---|---|---|
| Performance report and its export | 1,000 rows | [Google, 2022](https://developers.google.com/search/blog/2022/10/performance-data-deep-dive) |
| Search Analytics API, one request | 1 to 25,000 rows (`rowLimit`), 1,000 by default | [API reference](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) |
| Search Analytics API, all requests | 50,000 rows a day per site and search type, paged with `startRow` | [Getting all your data](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data) |
| Bulk export to BigQuery | No daily row limit | [Google, 2023](https://developers.google.com/search/blog/2023/02/bulk-data-export) |

The API returns only the top rows. Past the cap you lose the rarest queries and pages, which is where most of a large site’s long tail lives.

## What are anonymized queries?

Queries that were not issued by more than a few dozen users over two to three months. Google hides them to protect searchers’ privacy, according to its [2022 deep dive](https://developers.google.com/search/blog/2022/10/performance-data-deep-dive).

They still count in the chart totals, unless you add a query filter, in which case they drop out of the totals as well ([Search Console Help](https://support.google.com/webmasters/answer/17011259)). Bulk export leaves them out of the query rows ([Search Console Help](https://support.google.com/webmasters/answer/12918484)). That is why the sum of your query rows is almost always lower than the total clicks on the chart.

## How fresh is Search Console data?

| Data | Delay or range | Source |
|---|---|---|
| Final daily data | Typically 2 to 3 days | [Getting all your data](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data) |
| 24-hour view in the interface | A few hours | [Google, 2024](https://developers.google.com/search/blog/2024/12/recent-data-search-console) |
| Hourly data in the API (`HOURLY_ALL`) | Up to 10 days back | [Google, 2025](https://developers.google.com/search/blog/2025/04/san-hourly-data) |
| Bulk export, first data | Within 48 hours of setup, no backfill | [Search Console Help](https://support.google.com/webmasters/answer/12917675) |

Fresh data can still change until it becomes final, so compare full days that are at least 3 days old.

## What are the Search Console API quotas?

| API | Quota | Source |
|---|---|---|
| URL Inspection | 2,000 requests a day and 600 a minute, per site | [Usage limits](https://developers.google.com/webmaster-tools/limits) |
| Search Analytics | 1,200 queries a minute per site, and 1,200 per user | [Usage limits](https://developers.google.com/webmaster-tools/limits) |
| Search Analytics, per Cloud project | 30,000,000 queries a day and 40,000 a minute | [Usage limits](https://developers.google.com/webmaster-tools/limits) |

The URL Inspection quota is the one you hit first: 2,000 a day covers the important pages of most sites, but not every URL of a large one.

## What other limits are there?

| Limit | Number | Source |
|---|---|---|
| Example URLs per issue in the Page indexing report | 1,000 | [Search Console Help](https://support.google.com/webmasters/answer/7440203) |
| How long a fixed issue stays in the Page indexing report | 90 days after the last instance is gone | [Search Console Help](https://support.google.com/webmasters/answer/7440203) |
| Users per property | 100, not counting owners | [Search Console Help](https://support.google.com/webmasters/answer/7687615) |
| Who can set up bulk export | Property owners only | [Search Console Help](https://support.google.com/webmasters/answer/12917675) |
| Bulk export history | From the day you turn it on, kept until you set a partition expiration | [Search Console Help](https://support.google.com/webmasters/answer/12917675) |

## How do I get past the 1,000-row limit?

Three ways, from least to most setup:

1. **The API with paging.** Request 25,000 rows, then the next 25,000 with `startRow`, up to the daily cap. Any script or MCP server that calls the API can do this.
2. **Bulk export to BigQuery.** No row cap, but you need a Google Cloud project with BigQuery and owner access, and history starts on the day you turn it on.
3. **A tool that saves the data every day.** seoagentmcp pulls your Search Console data through the API every hour and keeps it, so your agent can compare any two periods. See [Search Console history](/search-console-history/) and the [Search Console MCP server](/google-search-console-mcp/).
