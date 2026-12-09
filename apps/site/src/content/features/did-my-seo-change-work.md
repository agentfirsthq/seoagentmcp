---
order: 2
title: 'How do I know if an SEO change worked? | seoagentmcp'
h1: How do I know if an SEO change worked?
description: 'seoagentmcp checks each SEO change on day 14 and day 28 against a forecast from the rest of your site: helped, hurt, no effect or inconclusive.'
eyebrow: Verdicts
answer: 'Measure the page’s clicks <strong>14 and 28 days</strong> after the change and compare them with a forecast built from the rest of the site over the same days. If the forecast says +4% and your page grew 23%, the change likely worked. seoagentmcp records each change when your agent ships it and sends a verdict on day 14 and day 28: helped, hurt, no effect or inconclusive. Title and description edits are judged by CTR.'
card: Your page against a forecast from the rest of the site. A verdict on day 14 and day 28.
demo:
  q: Did the new title on /pricing work?
  a: 'Helped. Clicks grew <strong>23%</strong>, from 41 to 50 a day, against a forecast of +4% from the rest of the site. Day 28 verdict arrives Dec 24.'
  next: Keep the title
faq:
  - q: How long should I wait to judge an SEO change?
    a: At least 14 days. Google needs time to recrawl the page, and Search Console data is 2 to 3 days late. seoagentmcp gives a first verdict on day 14 and a second on day 28, because some changes take longer to settle. Until then the answer says it is still measuring.
  - q: Why compare with a forecast instead of last month?
    a: Traffic moves for reasons that have nothing to do with your change, like seasonality or a Google update. The forecast is built from how the rest of the site moved, so it carries that shared movement, and what is left is the effect of the change.
  - q: What if I changed several pages at the same time?
    a: Edits to the same page on the same day are judged together. The verdict lists other changes that overlap its window, so you know when two edits can not be separated.
  - q: What happens when a change made things worse?
    a: The verdict is hurt, and your agent gets a task to roll it back. If you keep it anyway, the agent records that decision so the change leaves the waiting list.
related: [seo-quick-wins, why-did-my-traffic-drop, search-traffic-alerts]
---

## How a verdict is computed

| Step | What happens |
|---|---|
| Day 0 | Your agent records the change: page, kind (title, description, content, redirect and others), a summary and the commit |
| Day 14 | Clicks per day for the page are compared with a forecast built from the rest of the site |
| Day 28 | The same comparison over 28 days |
| No data yet | Search Console runs 2 to 3 days late, so the check waits a day and retries, up to 5 times |

Title and description edits are judged by CTR, other changes by clicks. CTR is only judged when the page ranks at position 15 or better. A result counts as helped or hurt only when the move is at least 2 standard deviations from normal. Below that the verdict is no effect, and with too few clicks it is inconclusive.

## What the answer looks like

Each verdict is one sentence with numbers, plus the data behind it: the before and after series, the baseline and any changes that overlap the window. While the window is open, the answer says which day it is on, for example "Measuring, day 3 of 14".

## Changes nobody logged

seoagentmcp also checks the title, description, H1, canonical and robots of your top 50 pages by clicks once a day. If one changes and no agent logged it, the change is added to the log by itself and gets a verdict like any other.

## Why day 14

Google says recrawling a page [can take from a few days to a few weeks](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl), and rankings and snippets need time to settle after that. Fourteen days also covers two full weeks, so weekday and weekend traffic are both counted. Day 28 catches changes that settle slowly.
