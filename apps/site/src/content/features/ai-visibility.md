---
order: 4
title: 'How do I track traffic from ChatGPT, Perplexity, Copilot?'
h1: How do I track traffic and citations from ChatGPT, Perplexity and Copilot?
description: 'AI visibility per page: visits from ChatGPT, Perplexity, Gemini and Copilot, Copilot citations in Bing, AI crawler visits and AI Overviews on your queries.'
eyebrow: AI visibility
answer: 'You need <strong>4 signals</strong>: visits from AI assistants (from GA4 or Umami), citations in Copilot answers (from Bing Webmaster Tools), AI crawler visits (from Cloudflare) and AI Overviews on your queries. seoagentmcp puts all four in one answer per page, so your agent can tell whether an edit made ChatGPT send more people. All four work today, together with your search data.'
card: Visits from ChatGPT and Perplexity, Copilot citations, AI crawler hits and AI Overviews, per page.
demo:
  q: Is ChatGPT sending us more visitors since the docs rewrite?
  a: 'Yes. ChatGPT sent <strong>1,240</strong> visits in 28 days, up 38%. Copilot cited /docs/setup 96 times, and GPTBot read the page 3 days after the change.'
  next: Apply the same rewrite to /docs/api
faq:
  - q: Can Google Analytics show traffic from ChatGPT?
    a: Yes. ChatGPT links carry utm_source=chatgpt.com, and GA4 and Umami record them as referrals. Cloudflare Web Analytics often counts the same visits as direct, so use GA4 or Umami for this.
  - q: How do I know if ChatGPT or Copilot cites my site?
    a: Bing Webmaster Tools reports how often Copilot cites your pages. For ChatGPT and Perplexity there is no official report yet, so your own agent runs your Search Console queries as prompts in ChatGPT, Perplexity, Gemini, Claude and Copilot, and seoagentmcp records which sites the answers cite. That costs nothing extra.
  - q: Which AI crawlers visit my site?
    a: GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot and others. Cloudflare reports verified bots by path, and seoagentmcp separates bots that train models from bots that fetch pages for a live answer.
  - q: What do I need to turn AI visibility on?
    a: Nothing beyond your connections. AI referrals come from GA4 or Umami, Copilot citations from Bing, crawler visits from Cloudflare and AI Overviews from SERP snapshots. All signals are available now.
related: [integrations, why-did-my-traffic-drop, google-search-console-mcp]
---

## The four signals and where they come from

| Signal | Source | What it tells you |
|---|---|---|
| Visits from AI assistants | GA4 or Umami | Which pages ChatGPT, Perplexity, Gemini and Copilot send people to |
| Copilot citations | [Bing Webmaster Tools](https://www.bing.com/webmasters/about) | How often Copilot answers cite each page |
| AI crawler visits | [Cloudflare](https://developers.cloudflare.com/ai-crawl-control/) | Which pages GPTBot, ClaudeBot and PerplexityBot read, and when |
| AI Overviews | Search result snapshots (optional, your own DataForSEO or treg.to key, at provider prices) | Whether Google shows an AI Overview on your queries and links to you |

AI answer runs add a fifth source: your Search Console queries become prompts, and seoagentmcp records which sites the answers cite. Your own agent asks ChatGPT, Perplexity, Gemini, Claude and Copilot in a browser and saves the answers, which is free. A paid provider on your own key, DataForSEO or treg.to, also works at provider prices with no markup. New prompts run 3 times on day one, then every 2 days, and once a week when the answers stop changing.

## Why one answer per page matters

Each signal alone is easy to misread. A drop in ChatGPT visits could be fewer citations, or the crawler not seeing your new page yet. seoagentmcp puts the four signals next to each page's search clicks and next to your change log. Every [verdict](/did-my-seo-change-work/) can then report AI visits and citations before and after the change, not only Google clicks.

## Setting it up

1. Connect GA4 or Umami. AI referrals are grouped by assistant from the referrer and the `utm_source=chatgpt.com` tag that ChatGPT adds to its links.
2. Connect Bing Webmaster Tools with an API key. ChatGPT search uses Bing among its sources, so being indexed in Bing matters for ChatGPT too.
3. Connect Cloudflare with an Analytics Read token. Check that "Block AI bots" is not stopping the search crawlers you want.

OpenAI lists its crawlers and what each one does on [its bots page](https://platform.openai.com/docs/bots).
