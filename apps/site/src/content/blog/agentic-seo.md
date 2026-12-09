---
title: 'Agentic SEO: what it is and what AI agents can do (2026)'
h1: 'Agentic SEO: what it is and how to do it in 2026'
description: 'Agentic SEO is AI agents doing SEO on your Search Console data, and a site agents can read and cite. What agents can do today and what gets you cited.'
answer: 'Agentic SEO means two things: an AI agent such as ChatGPT, Claude or Cursor doing SEO work on your own <strong>Search Console and analytics data</strong>, and a site that AI agents can read and cite. AI assistants sent <strong>0.32% of all website traffic</strong> in early 2026, 16 times more than in 2024. Google still sends most clicks, and it says optimizing for its AI features <a href="https://developers.google.com/search/docs/fundamentals/ai-optimization-guide">“is still SEO”</a>.'
card: 'Two meanings of agentic SEO, what an agent can do with your Search Console data today, and what really helps you get cited by ChatGPT and AI Overviews.'
cover: ../../assets/blog/agentic-seo/cover.png
published: 2026-11-21
updated: 2026-11-21
figureCaption: 'Google searches that led to a click, with and without an AI summary. Pew Research Center, March 2025 browsing data from 900 US adults.'
related:
  - google-search-console-mcp
  - seo-quick-wins
  - ai-visibility
sources:
  - title: 'Google Search Central: Optimizing your website for generative AI features on Google Search'
    url: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
    checked: 2026-11-21
  - title: 'Google Search Central: AI features and your website'
    url: https://developers.google.com/search/docs/appearance/ai-features
    checked: 2026-11-21
  - title: 'Google: AI Mode and Search announcements at I/O 2026 (May 19, 2026)'
    url: https://blog.google/products-and-platforms/products/search/search-io-2026/
    checked: 2026-11-21
  - title: 'SE Ranking: AI traffic research study, 101,574 sites (June 18, 2026)'
    url: https://seranking.com/blog/ai-traffic-research-study/
    checked: 2026-11-21
  - title: 'TechCrunch: ChatGPT reaches 900M weekly active users (Feb 27, 2026)'
    url: https://techcrunch.com/2026/02/27/chatgpt-reaches-900m-weekly-active-users
    checked: 2026-11-21
  - title: 'Ahrefs: AI Overviews reduce clicks, 300,000 keywords (Feb 4, 2026)'
    url: https://ahrefs.com/blog/ai-overviews-reduce-clicks-update/
    checked: 2026-11-21
  - title: 'Pew Research Center: Google users are less likely to click on links when an AI summary appears (July 22, 2025)'
    url: https://www.pewresearch.org/short-reads/2025/07/22/google-users-are-less-likely-to-click-on-links-when-an-ai-summary-appears-in-the-results/
    checked: 2026-11-21
  - title: 'Cloudflare: The crawl-to-click gap (Aug 29, 2025)'
    url: https://blog.cloudflare.com/crawlers-click-ai-bots-training/
    checked: 2026-11-21
  - title: 'Cloudflare Radar: 2025 Year in Review'
    url: https://blog.cloudflare.com/radar-2025-year-in-review
    checked: 2026-11-21
  - title: 'OpenAI: Overview of OpenAI crawlers'
    url: https://developers.openai.com/api/docs/bots
    checked: 2026-11-21
  - title: 'Anthropic: Donating the Model Context Protocol and establishing the Agentic AI Foundation (Dec 9, 2025)'
    url: https://www.anthropic.com/news/donating-the-model-context-protocol-and-establishing-of-the-agentic-ai-foundation
    checked: 2026-11-21
  - title: 'Search Console API: Usage limits'
    url: https://developers.google.com/webmaster-tools/limits
    checked: 2026-11-21
  - title: 'Search Console API: Search Analytics query reference'
    url: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
    checked: 2026-11-21
  - title: 'Ahrefs: llms.txt study, 137,210 domains (June 15, 2026)'
    url: https://ahrefs.com/blog/llmstxt-study/
    checked: 2026-11-21
  - title: 'Search Engine Journal: llms.txt shows no clear effect on AI citations, 300,000 domains (Nov 20, 2025)'
    url: https://www.searchenginejournal.com/llms-txt-shows-no-clear-effect-on-ai-citations-based-on-300k-domains/561542/
    checked: 2026-11-21
  - title: 'Ahrefs: Agentic SEO (May 19, 2026)'
    url: https://ahrefs.com/blog/agentic-seo/
    checked: 2026-11-21
faq:
  - q: Is agentic SEO just SEO automation with a new name?
    a: 'No. A script runs the same steps every time. An agent decides which data to pull, reads the result and picks the next step, for example from “clicks fell” to “which pages” to “was it the core update”. You still approve what ships.'
  - q: Do I need to code to do agentic SEO?
    a: 'No. A self-hosted MCP server such as seoagentmcp connects Search Console to ChatGPT or Claude once you deploy it to your Cloudflare account and your agent signs in with Google. Coding agents like Claude Code, Cursor or Codex help if you also want the agent to edit titles and pages in your repository.'
  - q: Which AI agent is best for SEO?
    a: 'Any agent that supports MCP works: ChatGPT, Claude, Cursor, Codex, Gemini and VS Code all do, per the Agentic AI Foundation announcement. The data you connect matters more than the model, because without Search Console the agent guesses.'
  - q: Will an AI agent replace an SEO specialist?
    a: 'It replaces the exporting, filtering and spreadsheet work. Deciding what the business should rank for, writing from real experience and approving changes still needs a person.'
  - q: How long until I see results from agentic SEO?
    a: 'A title fix shows in Search Console only after Google recrawls the page, and Search Console data runs 2 to 3 days behind. Give each fix at least 14 days. Compare the page with how the rest of the site moved before you call it a win.'
---

Most guides use the term for one of two things. Both matter, and they need different work.

| | AI agents do your SEO | AI agents read your site |
|---|---|---|
| Who acts | ChatGPT, Claude, Cursor or Codex, on your behalf | ChatGPT search, AI Overviews, Perplexity, coding agents |
| What it needs | Your Search Console, analytics and site data through MCP or an API | Indexed pages, crawlable HTML, clear answers and sources |
| What you measure | Clicks gained per fix, time saved | Citations, AI referral visits |
| Also called | AI SEO agents, SEO with MCP | GEO, AEO, LLM SEO |

## What is agentic SEO?

Agentic SEO is SEO where an AI agent does the work steps: it pulls data, finds the problem, proposes a fix and checks the result. The agent works on your real data, not on what it remembers about SEO. The second meaning is making your pages easy for agents and AI answer engines to read, quote and link.

The term is mostly used by tool vendors. Ahrefs’ own [guide](https://ahrefs.com/blog/agentic-seo/) splits SEO work into manual, workflow and agentic, where only the last one decides its next step from what it just found.

## How is agentic SEO different from GEO and AEO?

GEO (generative engine optimization) and AEO (answer engine optimization) are about the second meaning only: getting your page cited in AI answers. Agentic SEO also covers the first meaning, the agent doing the work. “Agentic search” is a third thing: AI that searches and acts for the user, like the agentic booking in Google AI Mode that Google [announced at I/O 2026](https://blog.google/products-and-platforms/products/search/search-io-2026/).

## What can an AI agent do for SEO today?

![Six dashboards and exported spreadsheets on the left, one chat with a ranked list of three fixes on the right](../../assets/blog/agentic-seo/before-after.png)

With Search Console and analytics connected, an agent can answer the questions you used to answer with exports and pivot tables:

| Task | Data the agent reads | What you get back |
|---|---|---|
| Find quick wins | Pages with a CTR below normal for their position, or stuck in positions 10 to 30 | Pages to retitle, ranked by clicks each could add |
| Diagnose a traffic drop | Clicks by page and query, Google update dates, analytics | The likely cause, with the pages and dates that show it |
| Check indexing | URL Inspection, up to 2,000 checks a day per site | Which pages are out of the index and why |
| Write the fix | The page, its queries, competitors’ titles | A new title and description, or a content gap to fill |
| Verify the fix | Clicks before and after, against a forecast from the rest of the site | A verdict: helped, no effect, hurt or inconclusive |

What still needs a person: choosing what the business should rank for, writing from real experience, adding original data, and approving every change before it ships.

![A loop of four cards around an agent: search data, a chat answer, a list of fixes, and a chart rising after the change](../../assets/blog/agentic-seo/loop.png)

The last step is the one most setups skip. A change that “felt right” is not a result. Compare the page with a forecast from the rest of the site over the same days, so a Google update or a seasonal swing does not get counted as your win.

## How do I connect Google Search Console to ChatGPT or Claude?

You have three options:

| Option | Setup | Limits |
|---|---|---|
| Export a CSV and paste it | None | 1,000 rows per report, stale the moment you export it |
| Raw API MCP server | A Google Cloud project, an OAuth client, a server you run | API quotas below, your own updates and hosting |
| Self-hosted MCP server on Cloudflare, such as [seoagentmcp](/google-search-console-mcp/) | One-click deploy to your Cloudflare account, a Google sign-in done by your agent instead of your own OAuth client | API quotas below, runs on your own Cloudflare account, updates with `git pull` |

MCP (Model Context Protocol) is the standard way to give agents tools. In December 2025 Anthropic [moved it to the Agentic AI Foundation](https://www.anthropic.com/news/donating-the-model-context-protocol-and-establishing-of-the-agentic-ai-foundation) and reported more than 10,000 active public MCP servers, with ChatGPT, Cursor, Gemini, Microsoft Copilot and VS Code supporting it.

Whatever you pick, the Search Console API sets the ceiling. One request returns up to [25,000 rows](https://developers.google.com/webmaster-tools/v1/searchanalytics/query). The [usage limits](https://developers.google.com/webmaster-tools/limits) allow 1,200 Search Analytics queries a minute per site and 2,000 URL Inspection checks a day per site. Our [Search Console limits page](/blog/search-console-data-limits/) lists the rest.

## Is it safe to give an AI agent access to Search Console?

It is, if the access is read-only. Google’s `webmasters.readonly` and `analytics.readonly` scopes let the agent read reports but not add users, remove URLs or change settings. The agent can only change your site if you also give it your code or your CMS, and then you should review its edits like any pull request.

## Is SEO dead because of AI?

No, but each ranking is worth fewer clicks. Pew Research Center tracked real Google searches from 900 US adults:

- Without an AI summary, **15%** of searches ended in a click on a result.
- With an AI summary, **8%** did.
- Only **1%** clicked a link inside the summary.

Ahrefs measured the same effect on 300,000 keywords: with an AI Overview, the first result got [58% fewer clicks](https://ahrefs.com/blog/ai-overviews-reduce-clicks-update/) than expected.

AI answers send traffic too, but little of it so far. Across 101,574 sites, [SE Ranking found](https://seranking.com/blog/ai-traffic-research-study/) AI assistants sent 0.32% of all visits in January to April 2026. That was up from 0.02% in 2024, and ChatGPT sent 74.78% of it. ChatGPT itself had [900 million weekly users](https://techcrunch.com/2026/02/27/chatgpt-reaches-900m-weekly-active-users) in February 2026. Google’s AI Mode passed 1 billion monthly users by May 2026.

So Google search still sends most of the traffic, and each ranking sends less of it. You need more pages ranking and better titles on the ones that rank, and that is the work agents do quickly.

## How do I get my site cited by ChatGPT and Google AI Overviews?

![One web page read by a person in a browser, a coding agent, a chat answer that cites one paragraph, and a crawler](../../assets/blog/agentic-seo/readers.png)

For Google, there are [no additional requirements](https://developers.google.com/search/docs/appearance/ai-features): a page must be indexed and eligible for a snippet. Google’s 2026 [guide for generative AI](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) says you do not need special files, markup, Markdown or chunked text.

For ChatGPT, allow `OAI-SearchBot` in robots.txt. OpenAI’s [crawler page](https://developers.openai.com/api/docs/bots) says sites that block it will not be shown in ChatGPT search answers. OpenAI has not said which search index ChatGPT uses, and studies disagree on how much it overlaps with Bing. Verifying your site in Bing Webmaster Tools costs nothing, so do it anyway.

On the page itself:

1. Answer the question in the first paragraph, with a number.
2. Use headings that match how people ask, like the ones on this page.
3. Put comparisons in HTML tables, not images.
4. Publish your own data. A page that first published a number is the one that gets quoted for it.
5. Link every number to its source and show who wrote the page and when it was updated.

## Does llms.txt work? Do I need Markdown versions of my pages?

Not for search. Ahrefs checked 137,210 domains: [97% of llms.txt files](https://ahrefs.com/blog/llmstxt-study/) got zero requests in May 2026. SE Ranking found [no measurable link](https://www.searchenginejournal.com/llms-txt-shows-no-clear-effect-on-ai-citations-based-on-300k-domains/561542/) between llms.txt and AI citations across about 300,000 domains. Google says llms.txt will neither help nor harm your visibility in Search.

Coding agents are the exception. In the same Ahrefs data, Claude Code was the second most frequent reader of llms.txt. If developers use your product, a short llms.txt and a Markdown copy of each page are cheap to ship. This site serves both, for example [this page as Markdown](/blog/agentic-seo/index.md).

## Should I block GPTBot, OAI-SearchBot and ChatGPT-User?

Block only what you do not want. Each OpenAI bot has one job:

| Bot | What it does | If you block it |
|---|---|---|
| `OAI-SearchBot` | Crawls pages for ChatGPT search | Your pages are not shown in ChatGPT search answers |
| `ChatGPT-User` | Visits a page when a user asks ChatGPT to | OpenAI says robots.txt rules may not apply to these visits |
| `GPTBot` | Collects pages to train models | Your text is not used for training; search is not affected |

Most AI crawling takes and gives little back. In Cloudflare’s data for July 2025, OpenAI crawled [1,091 pages for every visit it referred](https://blog.cloudflare.com/crawlers-click-ai-bots-training/), Anthropic about 38,066, and Perplexity about 195. Over the 12 months, 80% of AI crawling was for training, 18% for search and 2% for user actions. For a product site, being in the answer is usually worth more than the bandwidth, so allow the search and user bots.

## How do I see traffic from ChatGPT in Google Analytics?

Links that users click in ChatGPT usually carry `utm_source=chatgpt.com`, so in GA4 they show as that session source. Add other AI assistants you see in your referrers to the same custom channel and look at which landing pages they reach. Those pages are your proof of which content AI answers pick.

## How do I start with agentic SEO this week?

1. Connect Search Console and analytics to the agent you already use, read-only.
2. Ask where you can get more clicks this month, and fix the top three titles it finds.
3. Log the date of each change.
4. Allow `OAI-SearchBot` and verify the site in Bing Webmaster Tools.
5. Rewrite the first paragraph of your top five pages as a direct answer with a number.
6. After 14 days, ask the agent whether each fix worked, compared with pages you did not touch.
