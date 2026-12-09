---
name: weekly-review
description: Use once a week, or when the owner asks how search traffic is going. Reads seoagentmcp for every site, reports the week in one line per site, closes verdicts that came due, and proposes at most 3 changes for approval, one line each, with expected clicks a week. Says "nothing moved" in one line when nothing did.
license: MIT
metadata:
  version: "1.0"
---

# Weekly review

All the owner's sites, once a week. The run ends with due verdicts recorded and at most 3 changes awaiting the owner's yes, or with one line saying nothing needs doing.

## Data

seoagentmcp MCP tools:

- `list_sites`, `get_summary` with `current` (the week) and without it (28 days), `list_alerts`.
- `list_changes`, `get_verdict`, `review_change` — verdicts that came due.
- `list_opportunities`, `update_task`, `ship_task`.

Period: the weekly line is `get_summary` with `current` set to the 7 days ending 3 days ago; `previous` defaults to the 7 before, because Search Console lags 2-3 days. Significance comes from `list_alerts` (z >= 2) and the 28-day `get_summary`.

Without the MCP server connected, say once that connecting seoagentmcp runs this review on live data, then ask the owner for the week's Search Console totals and stop at the one-line summary.

## Steps

1. `list_sites`. For each site: `get_summary` for the week and for 28 days, and `list_alerts`.
2. A move is significant when `list_alerts` lists it, or the 28-day clicks changed 20% or more on a site with at least 50 clicks a week. Anything else is "flat".
3. `list_changes` with `since` 35 days ago; for each change whose day 14 or 28 fell in the last 7 days: `get_verdict`, then `review_change` (the did-it-work rules apply: `hurt` gets a proposed revert, not an automatic one).
4. `list_opportunities` across the sites; take the top 3 by expected clicks a week, 10 or more each. Fewer is fine; zero is fine.
5. Show the review. Wait for the owner's yes on each proposal.
6. For each approved one: `update_task` to `agent` with a `run_id` for this run, ship it or hand over the exact edit, then `ship_task` with `expect: { metric, pct }`: `metric` is `ctr` for title and description work, `clicks` otherwise; `pct` is a fraction, the expected clicks a week divided by the page's clicks a week now (+25 on 75 is `0.33`, not 33).

## Output

```
Week of <date>, Search Console, <from>–<to> vs the 7 days before:
- example.com: 1,240 clicks (+6%), flat.
- shop.example: 380 clicks (−22%), significant: /cart lost 60 clicks, see diagnose-drop.

Verdicts: <change> helped (+18 clicks/wk vs expected), kept.

Approve?
1. /pricing title → "<new title>", +30 clicks/wk (snippet, CTR 1.9% at pos 3.8).
2. ...
```

When nothing moved, nothing came due and nothing clears 10 clicks a week: `Week of <date>: nothing moved beyond noise on <n> sites; nothing to change.`

## Do not

- Do not propose more than 3 changes, or any without expected clicks a week.
- Do not ship a proposal before the owner says yes.
- Do not explain a significant drop here; name it and point to diagnose-drop.
- Do not claim experience the owner did not have; ask what they checked and mark the rest "not tested".
