---
name: did-it-work
description: Use when the owner asks whether an SEO change helped, or a logged change reached day 14 or day 28. Reads the seoagentmcp verdict, judged against what the rest of the site predicts, reports it in one line with numbers, and records the decision (kept, reverted, iterated) with review_change.
license: MIT
metadata:
  version: "1.0"
---

# Did it work

One change per run. The run ends with the verdict told to the owner and the decision recorded with `review_change`.

## Data

seoagentmcp MCP tools:

- `list_changes` — logged changes with their verdict so far; filter by site, url or since.
- `get_verdict` — helped, hurt, no_effect, inconclusive, or measuring with the day count. Clicks are judged against what the rest of the site predicts; title and description changes on CTR.
- `review_change` (write) — kept, reverted or iterated.
- `get_evidence`, `get_page`.

Without the MCP server connected, say once that connecting seoagentmcp judges the change against the rest of the site, then compare the owner's numbers for the 28 days before and after, and label the result "raw before/after, not adjusted for the site trend".

## Steps

1. Find the change: the one the owner named, else `list_changes` with `since` 35 days ago and the oldest change whose day 14 or 28 passed since the owner's last check. `list_changes` does not show past reviews, so ask the owner when they last checked if unsure.
2. `get_verdict`.
3. `measuring`: say the day count and the date to come back. Stop; do not guess.
4. `inconclusive` or `no_effect`: one line with the numbers. Suggest keeping it unless it costs something to keep.
5. `helped`: one line with the numbers. Record `kept`.
6. `hurt`: one line with the numbers, then propose the revert as the exact edit. Revert only with the owner's yes (or when `get_site_context` rules allow it alone).
7. `review_change` with the decision and a one-line comment that holds the verdict's numbers.

## Output

```
<change> on <page>, day <n>, Search Console <from>–<to>: <verdict>. Clicks <before> → <after> a week, expected <predicted> from the site trend (<delta> vs expected). Decision: <kept | reverted | iterated>.
```

## Do not

- Do not report `measuring` as a result, and do not guess a verdict before day 14.
- Do not credit the change for movement the verdict did not attribute to it.
- Do not judge two changes on one page apart when they shipped the same day; the verdict covers them together.
- Do not write "we tested" or "we saw" for anything the owner did not check; ask what they verified and mark the rest "not tested".
