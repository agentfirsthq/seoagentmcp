---
order: 8
title: 'How do I get alerts when my Google traffic drops?'
h1: How do I get an alert when my Google traffic drops?
description: 'Alerts to email, Telegram, Slack or a webhook when clicks leave the normal range, a key page drops out of the index or a change hurts. Digest every Monday.'
eyebrow: Alerts and digest
answer: 'Turn on alerts that fire only when a move is outside your site’s normal range, not on every daily wobble. seoagentmcp sends an alert to <strong>email, Telegram, Slack or a webhook</strong> when clicks shift by a z-score of 2 or more, when an important page leaves the index or when a change gets a hurt verdict, each with the likely cause. A digest with the week’s changes arrives every Monday.'
card: Email, Telegram, Slack or webhook when clicks leave your normal range. Daily noise stays quiet.
demo:
  q: Anything I should know about this week?
  a: '2 things. /pricing lost <strong>23%</strong> of clicks after a title change, and the new docs page got a helped verdict on day 14 (+18%).'
  next: Restore the /pricing title
faq:
  - q: Does Google Search Console send traffic drop alerts?
    a: Search Console emails you about indexing errors, manual actions and security issues, but not about traffic drops. You have to open the Performance report to notice a drop.
  - q: How does seoagentmcp decide what counts as a drop?
    a: It compares each day with the site's normal range and flags moves with a z-score of 2 or more, which means a change that random day-to-day noise rarely produces. Small daily wobbles do not trigger anything.
  - q: Which channels are supported?
    a: Email, Telegram, Slack and a signed webhook. Pick one or several per site.
  - q: What is in the weekly digest?
    a: Clicks and impressions against last week, significant moves with their likely cause, verdicts that came back, and the top tasks for the week. Nothing is included just to fill space.
related: [why-did-my-traffic-drop, did-my-seo-change-work, page-not-indexed]
---

## What triggers an alert

| Event | Example | Channel |
|---|---|---|
| Clicks outside the normal range | /pricing −23% in a week, z-score 2.8 | Email, Telegram, Slack, webhook |
| Important page out of the index | /docs/setup: Crawled, currently not indexed | Email, Telegram, Slack, webhook |
| Canonical changed to another site | Google chose a syndicated copy | Email, Telegram, Slack, webhook |
| Hurt verdict | New title lost 12% of clicks by day 14 | Email, Telegram, Slack, webhook |
| A source stopped syncing | Search Console access revoked | Email, Slack, webhook |

Each alert names the likely cause from the [12 checks](/why-did-my-traffic-drop/) and links to the evidence.

## Why a z-score and not a percentage

A 20% drop on a page with 10 clicks a day is noise. A 6% drop on a page with 5,000 clicks a day may be real. A z-score measures the move against how much that page usually moves, so a small site and a large site get alerts for the same reason: something unusual happened.

## Warnings before a deploy

A pull request comment on GitHub warns your team when a change touches a page with 2,000 clicks a month. A signed webhook lets your own tools react to any alert.
