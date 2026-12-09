---
name: quick-wins
description: Use when the owner wants more search traffic soon and asks what to do first. Starts from pages that already rank in seoagentmcp data, picks 3 to protect and 3 to push, each with expected clicks a week, then ships the top one and logs it. Not keyword research for new topics.
license: MIT
metadata:
  version: "1.0"
---

# Quick wins

Traffic the site almost has: pages that already rank, where one change moves clicks. One site per run. The run ends with the first change shipped and logged.

## Data

seoagentmcp MCP tools, all free:

- `list_sites`, `get_summary` — the baseline.
- `list_opportunities` — tasks ranked by expected clicks a week in `gain_week` (snippet, content, decay, revert, query_title_mismatch, cannibal, missing_section, site_drop, site_index).
- `get_page`, `update_task`, `ship_task`, `get_site_context`.

Period: the last 28 days against the 28 before, from Search Console.

Without the MCP server connected, say once that connecting seoagentmcp ranks these from the site's own Search Console data, then work from a pasted Search Console pages-and-queries export: positions 4-30 with impressions, CTR below the position's norm.

## Steps

1. `list_sites`, `get_summary`. Quote the baseline: clicks, impressions, CTR, position, change vs the previous 28 days.
2. `list_opportunities` for the site.
3. **Protect 3**: decay and revert tasks, pages losing clicks they had. **Push 3**: snippet, content (position 10-30), query_title_mismatch and cannibal tasks, pages with impressions to gain. Take them in the list's order; do not add work the list does not support.
4. Skip any task with no `gain_week` or under 10 expected clicks a week. When nothing clears that bar, say "no quick wins above 10 clicks a week right now" and stop.
5. Show the table and ask which one to start, default the top row.
6. `get_site_context` rules, then `update_task` to `agent` with the task id and a `run_id` you keep for this run. A conflict means another run holds it: take the next one.
7. `get_page` for that page; write the change (the new title, the section to add, the redirect). Ship it or hand the owner the exact edit.
8. `ship_task` with `expect: { metric, pct }`: `metric` is `ctr` for title and description work, `clicks` otherwise; `pct` is a fraction, the expected clicks a week divided by the page's clicks a week now (+25 on 75 is `0.33`, not 33). Tell the owner the verdict date.

## Output

One table, then a choice in two lines:

```
| # | Page | Task | Now | Expected | Why |
|---|------|------|-----|----------|-----|
| P1 | /pricing | decay | 120 clicks/wk, pos 6.1 | +40/wk | clicks down 35% in 28 days |
| G1 | /blog/x | snippet | 2.1% CTR at pos 4.3 | +25/wk | CTR half the norm for pos 4 |

Start with P1? Or pick another row.
```

After the change: `Shipped <task>: <change>. Verdict on <date>.`

## Do not

- Do not start from new keywords; this skill works on what already ranks.
- Do not list more than 3 + 3.
- Do not show a row without its expected clicks a week.
- Do not claim experience the owner did not have ("we tested"); ask what they checked and mark the rest "not tested".
