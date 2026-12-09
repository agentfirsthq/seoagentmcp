---
order: 3
title: 'How to increase website traffic from Google: ranked fixes'
h1: How do I increase my website traffic from Google?
description: 'Fix pages that already rank: a better title, a refresh or a missing section adds clicks in weeks. seoagentmcp ranks each fix by the weekly clicks it adds.'
eyebrow: Quick wins
answer: 'Start with pages that already rank: pages with a weak CTR for their position, and pages stuck in <strong>positions 10 to 30</strong>. A clearer title, a content refresh or a section for a query you miss adds clicks within weeks, faster than a new page. seoagentmcp finds these pages in your Search Console data and ranks each fix by the clicks a week it should add.'
card: Fixes ranked by the clicks a week each one should bring.
demo:
  q: Where can I get more clicks this month?
  a: 'Rewrite the title on /blog/pricing-guide. It ranks 6.2 for 14 queries with a 1.8% CTR, about <strong>+120 clicks a week</strong> if it reached a normal CTR.'
  next: Claim the task and ship it
faq:
  - q: What is an SEO quick win?
    a: A change that moves clicks within weeks on pages that already rank. The usual ones are rewriting a title with a low click-through rate, refreshing a page that is slowly losing traffic, and fixing an important page that left the index.
  - q: How is expected gain calculated?
    a: For a weak title it is the gap between the page's CTR and the normal CTR at its position, times its impressions. For a fading page it is the clicks lost against its own recent peak. Each task shows the numbers it was built from.
  - q: Can my agent do the tasks itself?
    a: Yes, within the rules you set. You keep three lists per site, things the agent does alone, things it asks first and things it never does. Tasks that need a person, like approving a spend, stay on your board.
  - q: Do two agents ever work on the same task?
    a: No. An agent claims a task for 6 hours before working on it. Another agent that tries gets an error with the name of the one holding it.
related: [did-my-seo-change-work, why-did-my-traffic-drop, page-not-indexed]
---

## The nine kinds of tasks

| Task | When it appears | Typical fix |
|---|---|---|
| Weak snippet | CTR below normal for the page's position | Rewrite the title and description |
| Content | The page ranks in positions 10 to 30 | Improve the content and add the missing sections |
| Fading page | Clicks down 30% or more against the page's own peak | Update the content |
| Roll back | A change got a hurt verdict | Restore the previous version |
| Not indexed | An important page left Google's index | Check the reason in URL Inspection and fix it |
| Missing page | Demand for a query, but no page that targets it | Add a page |
| Cannibalization | Two or more of your URLs take turns ranking for the same query | Merge them or link one to the other |
| Query and title mismatch | One query brings most of a page's impressions, but its words are missing from the title and H1 | Rewrite the title and H1 around the query |
| Link a new page | A new page that no other page links to | Add links from up to 5 donor pages, each with an anchor and a paragraph; checked a day later |

## Ranked by clicks, not by severity

Audit tools list hundreds of issues sorted by how bad they look. seoagentmcp sorts by expected clicks per week, so the first task is the one most likely to move traffic. A missing alt text on a page with no traffic never makes the top of the list.

## From task to verdict

When your agent ships a task, it calls `ship_task`. That closes the task, records the change and starts the day 14 and day 28 verdicts. The task says which metric it expects to move and by how much, and the verdict measures that metric. See [how verdicts work](/did-my-seo-change-work/).

Google's [title link guidelines](https://developers.google.com/search/docs/appearance/title-link) explain what makes Google rewrite a title. Your agent reads them before it changes one.
