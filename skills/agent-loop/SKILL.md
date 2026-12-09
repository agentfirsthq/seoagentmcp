---
name: agent-loop
description: Use when an agent runs on its own for a site, from a schedule or an alert, with no owner in the chat. Takes one seoagentmcp task, ships it as a pull request, logs it with the pull request number so the verdict clock starts at the merge, and stops. Leaves anything risky for the owner.
license: MIT
metadata:
  version: "1.0"
---

# Agent loop

One pass of unattended work on one site. The run ends with one task shipped as a pull request and logged, or with one line saying nothing needs doing. One task per run.

## Data

seoagentmcp MCP tools: `list_alerts`, `list_opportunities`, `get_board_due`, `update_task`, `list_changes`, `get_site_context`, `ship_task`, `log_change`.

The owner's launch template (Settings → Agent loop) starts this skill and holds the keys. Without the MCP server connected, say so in one line and stop.

## Steps

1. `list_alerts`, then `list_opportunities`. If nothing needs doing, say so in one line and stop.
2. Take one task and `update_task` it to `agent`. Before touching a page, `list_changes`: while its last change has no verdict, leave the page alone and take another task.
3. A new page only for a `missing_page` task with proof of demand, at most one a day, and not while the previous new page has an open `link_new_page` task. Write no articles without a task.
4. Make the fix on a branch named `seoagentmcp/<task id>` and open a pull request. Read `get_site_context` first; its rules win over this skill.
5. `ship_task` with the task id and `pr` set to the pull request number, and no `deployed_at` (`log_change` with `pr` for a fix that has no task). The change is pending: the 14 and 28 day clock starts on the day the pull request is merged, and a pull request closed without a merge returns the task to the list.
6. Stop.

## Who merges

Not you. The owner's workflow merges a pull request only when it is yours, logged as above, not risky, and CI is green on the exact commit being merged. Risky means a site-wide change (robots, template, redirect) or a page with 100 or more clicks in 28 days. Those wait for the owner in the weekly digest.

## Do not

- Do not merge a pull request, approve your own, or change the rules in the launch template.
- Do not post in communities (Reddit, Hacker News, forums, Discord, Telegram groups) or answer other people's posts; such tasks belong to the owner.
- Do not create personas or reviews, hide instructions for AI crawlers, or build doorway pages.
- Do not enter passwords or solve CAPTCHAs; write to the owner instead.
- Do not take a second task in one run.
- Do not count published pages or closed tasks as success; success is users and clicks.
