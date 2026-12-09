---
order: 7
title: 'Why is my page not indexed by Google? | seoagentmcp'
h1: Why is my page not indexed by Google?
description: 'Usual causes: noindex, a robots.txt block, another canonical, "Crawled, currently not indexed" or a 404. seoagentmcp checks key pages daily and alerts you.'
eyebrow: Index watch
answer: 'The usual reasons are a <code>noindex</code> tag, a robots.txt block, Google choosing a different canonical, a 404 or redirect, or Google deciding the page is not worth indexing yet ("Crawled, currently not indexed"). seoagentmcp checks your <strong>top 100 pages</strong> by clicks with Google’s URL Inspection API and alerts you the day an important page drops out, with the reason Google gives.'
card: Your top 100 pages checked in Google’s index, and an alert the day one drops out.
demo:
  q: Are any of our important pages out of the index?
  a: '/docs/setup is out since Nov 18: <em>Crawled, currently not indexed</em>. It had 640 clicks last month. The other 99 checked pages are indexed.'
  next: Check what changed on /docs/setup
faq:
  - q: How do I check if a page is indexed by Google?
    a: Paste the URL into the URL Inspection tool in Search Console. It shows whether the page is indexed, which canonical Google chose, when it was last crawled and whether robots.txt allows it. seoagentmcp runs the same check through the API on a schedule.
  - q: What does "Crawled, currently not indexed" mean?
    a: Google fetched the page but chose not to index it for now. There is no error to fix. It usually means Google sees the page as low value or too similar to another page. Improving the content and internal links is the usual fix.
  - q: Which pages does seoagentmcp check?
    a: Your top 100 pages by clicks over the last 28 days, the money pages you name, and pages your agent changed recently. Google allows 2,000 inspections a day per property, so checks are spread across days.
  - q: Does seoagentmcp crawl my whole site?
    a: Yes, on request. Daily checks cover important pages through URL Inspection and your sitemap status. A separate audit crawl of the whole site reports only issues that are new or fixed since the last run.
related: [why-did-my-traffic-drop, seo-quick-wins, search-traffic-alerts]
---

## Reasons a page is not indexed

| Status in Search Console | What it means | Usual fix |
|---|---|---|
| Excluded by "noindex" tag | The page asks not to be indexed | Remove the tag if the page should rank |
| Blocked by robots.txt | Google is not allowed to crawl it | Change the robots.txt rule |
| Duplicate, Google chose different canonical | Google indexes another URL instead | Make the canonical and internal links agree |
| Not found (404) | The URL returns an error | Restore the page or redirect it |
| Page with redirect | The URL redirects elsewhere | Link to the final URL |
| Crawled, currently not indexed | Fetched, not indexed for now | Improve content and internal links |
| Discovered, currently not indexed | Known, not crawled yet | Link to it from indexed pages, submit the sitemap |

Google lists every status in its [Page indexing report help](https://support.google.com/webmasters/answer/7440203).

## What seoagentmcp watches

- **URL Inspection** on important pages: index verdict, coverage state, the canonical you set and the one Google chose, last crawl time and robots.txt state. Built on the [URL Inspection API](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect).
- **Sitemaps** once a day: errors, warnings and how many URLs you submitted.
- **Alerts** when an important page leaves the index or Google picks another site's canonical. A task to fix it goes to the top of your list, ranked by the clicks at risk.

Being out of the index is one of the 12 causes seoagentmcp checks when [traffic drops](/why-did-my-traffic-drop/).

## The audit crawl

For the whole site, run the audit crawl. It reports only problems that are new or fixed since the last run, so you read a short diff, not the same long list every time.
