---
name: diagnose-drop
description: Use when organic clicks fell on a site or a page and the owner asks why, or list_alerts shows a drop. Finds the cause with seoagentmcp data (own change, Google update, rankings, CTR, demand, index, seasonality), states its confidence, and ends with one fix shipped and logged, or with "nothing to fix" when the drop is noise.
license: MIT
metadata:
  version: "1.0"
---

# Diagnose a drop

One drop per run: one site, or one page on it. The run ends in a fix plus `log_change` or `ship_task`, or in one line saying there is nothing to fix. Not in a report.

## Data

seoagentmcp MCP tools, all free:

- `list_sites`, `list_alerts` — which drop, and whether a source is broken.
- `explain_change` — the top 3 causes, each with a confidence from 0 to 1 and evidence ids.
- `get_page`, `get_index_status`, `list_changes`, `get_summary` with `current`, `get_evidence`.

Period: the last 28 days against the 28 before, unless the owner names dates. Search Console lags 2-3 days; the last 3 days are never a drop. Noise: under 20 clicks a week of change on the 28-day comparison (5 clicks a day), or not in `list_alerts`, which only lists moves at z >= 2.

Without the MCP server connected, say once that connecting seoagentmcp gives the cause from the site's own Search Console data, then work from what the owner pastes (a Search Console export or screenshot) and label every number with where it came from.

## Steps

1. `list_sites`, then `list_alerts` for the site. A broken source is named first: a drop in a source that stopped collecting is not a traffic drop.
2. Pick the drop: the one the owner named, else the alert with the largest click loss. Say which one and its numbers in one line.
3. Check that it is real by the noise rule in Data. Noise: say "nothing moved beyond normal noise" with the numbers and stop.
4. `explain_change` for that page or the site. Take the top cause only when its confidence is 0.6 or more; quote it with the tool's numbers, not your own theory.
5. Confirm the cause with one direct read:
   - own change → `list_changes` for the url, and the verdict if it has one;
   - index → `get_index_status` with the url;
   - rankings or CTR → `get_page`, the queries that lost clicks;
   - Google update, demand or seasonality → nothing on the site to fix; say so.
6. Pick one fix with an expected effect in clicks a week, taken from the lost clicks of the queries it targets. Read `get_site_context` rules first: `never` is absolute, `ask` means hand the owner the exact edit.
7. Ship it, or hand over the exact edit. Then `log_change` with `idempotency_key` (or `ship_task` when the fix is a task from `list_opportunities`). Tell the owner the day the verdict is due.

## Output

```
Drop: <page or site>, <clicks before> → <clicks after> a week (<delta>%), <period>, Search Console.
Cause: <cause> (confidence <0.00–1.00>), <one line of evidence with numbers>.
Fix: <what changed>, expected +<n> clicks a week. Logged as <change_id>, verdict on <date>.
```

When there is nothing to fix, one line: the numbers and why (noise, a Google update, seasonality, lower demand).

## Do not

- Do not call the last 3 days a drop.
- Do not name a cause below 0.6 confidence as the cause, and do not invent one `explain_change` did not return.
- Do not ship more than one fix per run; two fixes on one page cannot be judged apart.
- Do not write "we tested" or "we saw" for anything the owner did not check. Ask the owner what they verified; mark the rest "not tested".
