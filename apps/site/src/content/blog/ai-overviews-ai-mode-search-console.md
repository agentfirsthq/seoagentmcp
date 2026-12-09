---
title: 'AI Overviews and AI Mode in Search Console: what counts'
h1: 'AI Overviews and AI Mode in Search Console: how clicks, impressions and position are counted'
description: 'AI Overviews give every link one position, AI Mode follow-ups count as new queries, and since December 2026 the Generative AI report shows clicks.'
answer: 'Search Console counts AI Overviews and AI Mode in the main Performance report. An <strong>AI Overview takes one position</strong>, and every link in it gets that position. Since <strong>December 1, 2026</strong> the separate <a href="https://support.google.com/webmasters/answer/16984139">Generative AI report</a> also shows clicks and CTR from AI features, on top of the impressions it showed since June.'
card: 'How Search Console counts clicks, impressions and position in AI Overviews and AI Mode, what the Generative AI report shows, and what you still can’t see.'
cover: ../../assets/blog/ai-overviews-ai-mode-search-console/cover.png
published: 2026-12-08
updated: 2026-12-08
figureCaption: 'How Search Console counts each generative AI surface. From Search Console Help, checked December 8, 2026.'
sources:
  - title: 'Search Console Help: What are impressions, position, and clicks? (AI Mode and AI Overviews)'
    url: https://support.google.com/webmasters/answer/7042828
    checked: 2026-12-08
  - title: 'Search Console Help: Generative AI performance report (Search)'
    url: https://support.google.com/webmasters/answer/16984139
    checked: 2026-12-08
  - title: 'Google Search Central blog: Search Generative AI performance reports in Search Console (June 2026)'
    url: https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports
    checked: 2026-12-08
  - title: 'Search Engine Roundtable: Search Console adds generative AI click data, query groups and AI impression share (December 2026)'
    url: https://seroundtable.com/google-search-console-generative-ai-data-42650.html
    checked: 2026-12-08
  - title: 'Ahrefs: AI Overviews reduce clicks by 34.5%'
    url: https://ahrefs.com/blog/ai-overviews-reduce-clicks/
    checked: 2026-12-08
faq:
  - q: Are AI Overview clicks included in Search Console?
    a: 'Yes. A click on a link to your site in an AI Overview counts as a click in the Performance report, mixed in with regular results. Since December 1, 2026 the Generative AI report also shows those clicks on their own.'
  - q: What position does an AI Overview get in Search Console?
    a: 'One position for the whole block. Every link inside the AI Overview gets the same position, so being the first or the fifth source looks the same in the report.'
  - q: Does Search Console show AI Mode queries?
    a: 'AI Mode impressions and clicks are counted in the Performance report under the query that was asked, and a follow-up question counts as a new query. The Generative AI report groups queries instead of listing them, because Google says most of them are one of a kind.'
  - q: Does Search Console count Search Labs experiments?
    a: 'No. Google says data from experiments in Search Labs is not included, because they are still in active development.'
related: [ai-visibility, why-did-my-traffic-drop, google-search-console-mcp]
---

## How each AI surface is counted

| Surface | Impression | Click | Position |
|---|---|---|---|
| AI Overview | Standard rules: your link was shown | A click on a link to your page | One position for the whole block, shared by every link in it |
| AI Mode | Standard rules | A click on a link to an external page | Same method as a results page; carousels and image blocks use their usual rules |
| AI Mode follow-up question | Counted as a new query | Counted under the new query | Counted under the new query |
| Search Labs experiments | Not counted | Not counted | Not counted |

All of it lands in the main Performance report next to regular results, under Web search ([Search Console Help](https://support.google.com/webmasters/answer/7042828)).

## What the shared position does to your report

An AI Overview usually sits at the top, so a link inside it often gets position 1 or close to it. If you are cited as the fourth source, you still get that top position. Two things follow:

- Average position can improve while clicks fall. People read the overview and leave: Ahrefs found the top result gets a 34.5% lower CTR when an AI Overview is present.
- You can’t tell from the Performance report whether you were the first source or the last.

## What the Generative AI report shows

Google launched the report on June 3, 2026 and rolled it out to all sites on August 31, 2026. It sits under Search results and under Discover.

| Data | Since |
|---|---|
| Impressions in AI Overviews, AI Mode and Discover AI features | June 2026 |
| Pages, countries, devices, dates (hourly to monthly) | June 2026 |
| Clicks and CTR from AI features | December 1, 2026 |
| Query groups instead of single queries | December 2026, rolling out |
| AI impression share for those query groups | December 2026, rolling out |

Query groups exist because Google says most of these queries are one of a kind and can’t be shown without breaking its privacy rules ([SER](https://seroundtable.com/google-search-console-generative-ai-data-42650.html)).

## What you still can’t see

- Which AI feature a single click came from inside the main report: AI Overview, AI Mode and regular results are mixed there.
- Your place among the sources in an AI Overview.
- Single AI Mode queries in the Generative AI report.
- ChatGPT, Perplexity, Claude and Gemini outside Google Search. Search Console covers Google only.

## How seoagentmcp tracks AI visibility

The agent pulls the Performance report and splits each change by query, page and position, so a page that keeps its position but loses CTR is flagged as a likely AI Overview effect. Outside Google, it counts visits from ChatGPT, Perplexity, Gemini and Copilot in GA4 or Umami, Copilot citations from Bing Webmaster Tools and AI crawler visits from Cloudflare, per page. See [AI visibility](/ai-visibility/).
