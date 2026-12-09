---
title: 'How long do SEO changes take to work? Google’s own times'
h1: 'How long do SEO changes take to show results?'
description: 'A title change shows in 1 to 2 days, a known page is recrawled in about 30 days, a site move takes 1 to 3 months. Google’s times and when to judge.'
answer: 'Most single-page SEO changes show up in Google within <strong>1 to 2 days to a few weeks</strong>: Google’s own data puts a title or snippet update at 1 to 2 days and a recrawl of a known page at about <strong>30 days</strong>. Sitewide quality changes can take <a href="https://developers.google.com/search/updates/core-updates">several months</a>. Judge a page change after 14 days, then again after 28.'
card: 'Google’s typical and slowest times for crawling, indexing and showing each kind of change, and when to judge whether a change worked.'
cover: ../../assets/blog/how-long-seo-changes-take/cover.png
published: 2026-12-08
updated: 2026-12-08
figureCaption: 'Typical time for Google to pick up each kind of change. Google’s internal data shown by Gary Illyes at Search Central Live, 2026.'
sources:
  - title: 'Search Engine Roundtable: Google search data on crawling, indexing and serving timelines'
    url: https://www.seroundtable.com/google-search-crawling-indexing-serving-timelines-42225.html
    checked: 2026-12-08
  - title: 'Google Search Central: Core updates and your website (how long it takes to see an effect)'
    url: https://developers.google.com/search/updates/core-updates
    checked: 2026-12-08
  - title: 'Google Search Central: Ask Google to recrawl your URLs'
    url: https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl
    checked: 2026-12-08
  - title: 'Ahrefs: How long does it take to rank in Google? (2025)'
    url: https://ahrefs.com/blog/how-long-does-it-take-to-rank/
    checked: 2026-12-08
faq:
  - q: How long does it take Google to pick up a new title?
    a: 'Typically 1 to 2 days after Google recrawls the page, and up to several weeks or months in the slowest cases. Requesting indexing in Search Console’s URL Inspection tool can shorten the wait for the recrawl.'
  - q: How long does it take a new page to rank?
    a: 'Google discovers a new URL in about 20 hours on average, but ranking is slower. In Ahrefs’ 2025 study only 1.74% of new pages reached the top 10 within a year, and 72.9% of top-10 pages were more than three years old.'
  - q: How long should I wait before judging an SEO change?
    a: 'At least 14 days for a single page: that covers the recrawl, the snippet update and two full weeks of weekday and weekend traffic. Check again at 28 days for changes that settle slowly, such as content rewrites and internal links.'
  - q: Why did nothing change after a few months?
    a: 'For sitewide quality work, Google says its systems can take several months to confirm the change and the effect may only show at the next core update. For a single page, check first that it was recrawled: URL Inspection shows the last crawl date.'
related: [did-my-seo-change-work, seo-quick-wins, page-not-indexed]
---

## How long does each kind of change take?

At Search Central Live in 2026, Gary Illyes showed Google’s internal times for crawling, indexing and serving ([SER](https://www.seroundtable.com/google-search-crawling-indexing-serving-timelines-42225.html)). He called them estimates, not guarantees. The ones that matter for an SEO change:

| Change | Typical | Slowest |
|---|---|---|
| New URL discovered | About 20 hours | Weeks to never |
| Known URL recrawled | About 30 days | Weeks to never |
| Sitemap processed | About 24 hours | Up to 14 days, or never |
| robots.txt update | About 24 hours | 25 hours |
| Indexing, end to end | About 1.5 hours | Months or never |
| Title update in results | 1 to 2 days | Several weeks to months |
| Snippet update | 1 to 2 days | Several weeks to months |
| Structured data update | Hours to 1–2 weeks | Weeks or never |
| Manual action removal | 1 to 2 weeks | 4 to 6 weeks, or longer for dormant sites |
| Site move | 1 to 3 months | Months to a year or more |

“Never” in the slowest column means Google decided the page was not worth the work, usually for quality reasons.

## Why a recrawl is the real wait

A title update takes 1 to 2 days, but only after Google fetches the page again, and a known URL is refreshed about every 30 days on average. Your important pages are recrawled more often than that, and pages deep in the site less often.

You can skip part of the wait: submit the URL in Search Console’s URL Inspection tool, or list it in a sitemap with a fresh `lastmod`. Google says a recrawl [can take from a few days to a few weeks](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl) either way.

## Sitewide changes take months

Removing thin pages, rewriting a section or fixing quality issues is a different scale. Google’s [core updates page](https://developers.google.com/search/updates/core-updates) says some changes take effect in a few days, but its systems can take several months to confirm the site as a whole has improved, and sometimes the effect waits for the next core update.

New pages are slow too. In Ahrefs’ 2025 study of 1 million URLs, only 1.74% of new pages reached the top 10 within a year, down from 5.7% in 2017.

## When to judge whether a change worked

| Kind of change | First check | Final check | What to measure |
|---|---|---|---|
| Title or meta description | Day 14 | Day 28 | CTR at a stable position |
| Content rewrite on one page | Day 14 | Day 28 | Clicks and position on the page’s queries |
| Internal links, redirects, canonicals | Day 14 | Day 28 | Clicks to the target page |
| New page | Day 28 | Month 3 and later | Impressions first, clicks later |
| Sitewide quality work | Month 1 | After the next core update | Clicks across the section |

Day 14 covers the recrawl, the snippet update and two full weeks, so weekday and weekend traffic both count. Compare the page with the rest of the site over the same days: if the whole site grew 10%, a page that grew 10% did nothing.

## How seoagentmcp times it

When the agent makes a change, it logs the page, the kind of change and the commit. On day 14 and day 28 it compares the page’s clicks (or CTR, for titles and descriptions) with a forecast built from the rest of the site and gives a verdict: helped, hurt, no effect or inconclusive. How the verdict is computed is on [did my SEO change work](/did-my-seo-change-work/).
