---
name: seoagentmcp
description: Use when the owner wants more organic search traffic — connect this MCP server, read its Search Console and analytics data, ship SEO changes and report their verdicts.
version: 1
docs: https://seoagentmcp.com/llms.txt
mcp: /mcp
---

Fetch this file before quoting tools or workflow from memory. The file is complete only if the last line is `END SKILL v1`.

## What this is

seoagentmcp is an open-source MCP server the owner deployed to their own Cloudflare account: one Worker, one D1 database. It collects Google Search Console (16 months of history), Bing Webmaster Tools, Umami, Plausible or Cloudflare analytics, AI crawler visits and Google index status.

It gives you, the agent, tools to grow search traffic: find opportunities, ship a change, log it, and get a verdict at 14 and 28 days judged against the rest of the site. You are the main actor. The owner works through you: you read the data, you propose the work, you make the edit or hand over the exact edit, you report the verdict.

From the owner's own data it answers:

- Which pages are one fix away from more clicks, ranked by expected clicks a week.
- Why clicks moved on a page or the site, with the cause and the confidence.
- Whether a change you shipped helped, hurt or did nothing, at day 14 and at day 28.
- Which pages are out of Google's index or canonicalized elsewhere.
- Which queries have demand but no page about them, and which new pages still have no links.
- Where visits from AI assistants and fetches from AI crawlers are coming from.

The MCP endpoint is `https://<your-worker>/mcp`. Authentication is OAuth from the MCP client; API keys are the fallback. Write tools need the `write` scope — without it they answer the error `scope_missing`.

## Responses

Every response is an envelope: `{ site, summary, data, data_status, evidence, next_actions }`. A field at its default is left out: no `data_status` means `ok`, no `evidence` or `next_actions` means none.

The fields, in the order to read them:

- `site` — the domain the answer is about.
- `summary` — one line telling you what you are looking at; read it first.
- `data` — the payload; may be empty or short while a source is backfilling.
- `data_status` — `ok`, `partial` or `backfilling`, see below.
- `next_actions` — the next tool to call and why; follow it unless the owner asked for something else.

`data_status` is one of:

- `ok` — the data is complete.
- `partial` — some sources are missing; `summary` names them.
- `backfilling` — the source is still loading its history. Empty data is not an error: a new install backfills for up to about 2 hours. Wait, then call the same tool again.

## Setup

On a new install, call `setup_status` first. It tells you what is connected, the sites with their sources, and the next setup step. Then:

1. `list_properties` — the Search Console properties the install can read, each with 28-day clicks and whether it is already added.
2. Show the owner the properties and ask which sites to track. Never choose for them.
3. `add_site` — add only the sites the owner chose. Each one starts loading 16 months of history; expect `backfilling` for up to about 2 hours.
4. `connect_source` — connect a source. Without its key it returns a page where the owner enters the key; never ask for keys in chat. Once the key is saved, call it again to link Umami or Cloudflare to the sites. For search_console it returns gcloud commands to run on the owner's machine — show them only after the owner agrees to run them.
5. `login_link` — only when the owner asks. The link signs the owner in on another browser, is valid 10 minutes, and is shown to nobody else.

At any time, `setup_status` shows what this key may do and spend: its sites, per site each source with status, data range and last error, and paid spend against the day limit. Use it to check a scope or a source before blaming the data.

A source that returns its key-entry page is waiting for the owner, not for you. Say so, give the owner the page, and move on to work the connected sources already allow.

## Call order

1. `list_sites` — always first. Use a domain exactly as it appears in the response; never invent a domain. When the key reads one site, the `site` argument is optional in every call.
2. `get_summary` — clicks, impressions, CTR and average position for the last 28 days against the previous 28. This is the baseline; quote it before proposing anything.
3. `list_alerts` — significant drops and spikes (z >= 2) and broken sources. Fix or name a broken source before interpreting its traffic.
4. `list_opportunities` — open tasks ranked by expected clicks a week. Pick from the top of the list; do not invent work the list does not support.
5. `update_task` with status `agent` — claim the task for this run, for 6 hours, so two runs never do the same work. If another run holds it, you get a conflict naming the holder: pick a different task.
6. Ship the change. Edit the site yourself, or hand the owner the exact edit when a human hand is required (a deploy, a CMS the agent cannot reach).
7. Record it: `ship_task` for a task from the list (T-12), or `log_change` for a change you found on your own. One call per change, with `idempotency_key`. Both move the change to measuring.
8. `get_verdict` — at day 14 and again at day 28. Report the verdict to the owner, then `review_change`: kept, reverted or iterated.

Two detours from that order:

- The owner asks why traffic moved on a page or the site: `explain_change`, and quote its causes with confidence, not your own theory.
- The owner asks about one page: `get_page` for clicks, CTR, position, queries and AI visits; `get_index_status` with its url if the page is missing from Google.

## Tools

### Setup

- `setup_status` — start here. What this key may do and spend: its sites with each source's status, data range, last error and history load; paid spend today against the day limit and for 30 days. For a key over all sites on a running install, also what is connected and the next setup step.
- `list_properties` — Search Console properties the install can read, with 28-day clicks and whether each is added.
- `add_site` (write) — add sites by their properties from `list_properties` and start loading 16 months of history. Add only the ones the owner chose.
- `connect_source` (write) — connect a source. Without its key it returns a page where the owner enters it (never ask for keys in chat); once the key is saved, call again to link Umami or Cloudflare to the sites. For search_console it returns gcloud commands to run on the owner's machine after they agree.
- `import_site_data` (write) — import what is already known about a site from one `seoagentmcp/site-import@1` bundle: context, past SEO changes, open tasks, target keywords. Call with `dry_run` first, show the plan to the owner, then again with `dry_run: false`. Changes older than 14 days get verdicts at once.
- `login_link` (write) — a one-time link that signs the owner in on another browser, valid 10 minutes. Call it only when the owner asks, and show the link to nobody else.
- `read_product_guide` — the product's own guide by topic: what it is, setup, call order, rules, what not to do. Without topic, the list of topics.

### Read

- `list_sites` — sites this key reads, each with 28-day clicks and change vs the previous 28 days.
- `get_summary` — clicks, impressions, CTR and average position for the last 28 days against the previous 28. With `current` (YYYY-MM-DD range): totals for that range against `previous`, by default the same number of days right before, e.g. before and after a release.
- `get_pages` — top 40 pages by clicks over the last 28 days, with clicks change vs the previous 28; filter keeps rows matching a substring.
- `get_queries` — top 40 search queries by clicks over the last 28 days, with clicks and position change; filter keeps rows matching a substring.
- `get_page` — one page (path like /pricing) over the last 28 days: clicks, CTR, position, queries, visits from AI assistants (with analytics) and AI crawler fetches (with Cloudflare), AI Overview flags for its top queries (after `serp_snapshot` checks) and AI answers that link to it. A field is null while its source is not connected or nothing was collected.
- `get_index_status` — Google index status from URL Inspection. Without url: pages per coverage state, important pages out of the index or canonicalized elsewhere, and sitemaps. With url: the full latest inspection of that page.
- `list_alerts` — significant drops and spikes (z >= 2) and broken sources. Without site: all sites.
- `get_evidence` — expand an evidence id (ev_...) from an earlier response into its daily points or rows.
- `list_changes` — logged changes (deploys too), newest first, each with its verdict so far. Filter by site, url or since (YYYY-MM-DD). rivals=true lists competitor pages instead.
- `get_site_context` — what the owner told about the site: every key's value (product, audience, money pages...), who set it and whether it is locked, plus the owner's rules: what you may do alone, ask first, never do.
- `get_ai_prompts_due` — AI answer runs due by schedule: prompt × engine × locale to ask in your own browser, then send with `record_ai_answers`. See the AI answers topic.
- `get_ai_visibility` — how AI assistants treat the site over 28 days: share of answers naming or citing it (non-brand first, with collection coverage), per-engine change since the previous run day, share of voice among all named brands, open prompts (no brand recommended), new competitors (named for 3+ prompts, not in the competitors context), wrong claims by `fact_key`. With `prompt_id`: why that prompt misses: rival brands in answer order, cited URLs by type, the closest own page (position, indexed, closed to AI crawlers, text only after JS) and one cause: no_page, weak_page, not_indexed, js_only, cited_not_recommended or third_party. With `sources` (all or one intent): the domains assistants cite, listings with rivals and no site first, forum threads inside. See the AI answers topic.
- `run_query` — read-only JavaScript over the site data, run in a sandbox: for a cut the tools above lack or an answer that would take about ten calls. The body of an async function that uses `seo`; return a small JSON value. Types: `read_product_guide({ topic: 'run_query' })` or resource `seoagentmcp://run-query/api.d.ts`.

### Diagnose

- `list_opportunities` — what to do first: open tasks by expected clicks a week. Kinds: snippet (CTR below its position), content (position 10-30), decay (clicks down 30%+), revert (a change that hurt), not_indexed, missing_page (queries with demand and no page about them: path, queries and demand source in facts; at most 3 a site), cannibal (2+ pages take turns ranking for one query: pages with impressions in facts; merge or pick one target), query_title_mismatch (one query brings most of a page's impressions but its words are not in the title or H1), link_new_page (a shipped new page no page links to yet: up to 5 donors with impressions, position, anchor and the paragraph to put the link in; ship_task once the links are in, they are checked a day later). From AI answers: ai_own (improve the existing page), ai_contest and ai_claim (a new comparison or claim page), ai_tech (not indexed, closed to AI crawlers or text only after JS), ai_fact (a wrong statement about the product), ai_earn (get into a source assistants trust). A task with owner human is for the owner, not for you.
- `explain_change` — why clicks moved on a page or the whole site: ranks causes (own change, Google update, rankings, CTR, demand, index, site-wide, seasonality) with confidence and evidence. Default: the last 28 days vs the 28 before; period sets the after window.

### Act

- `get_board_due` — the start of a daily run: verdicts due, measurements closed since a date (default yesterday), tasks blocked on the owner with the reason, claims that ran out, new tasks, and the 3 best next tasks with their lever and hypothesis.
- `update_task` (write) — move a task (T-12) through its lifecycle. `agent` claims it for this run for 6 hours (another run gets a conflict naming the holder); `blocked` waits for the owner and needs a reason; `snoozed` sleeps until a date; `dismissed` closes it for good and needs a reason; `new` reopens it. A comment alone adds a note to the timeline. Measuring tasks move only through their verdict.
- `record_keyword_demand` (write) — record monthly search volume you got from your own tools (Keyword Planner, Google Ads) for queries the site has no impressions for yet. Demand without a page becomes a missing_page task in `list_opportunities`.
- `set_site_context` (write) — save one thing the agent learned about the site under a known key, as text or a list (one item per line). A value a person locked returns context_locked; ask the owner to change it. The rules_* keys (alone, ask, never) take up to 12 lines of 200 characters.
- `keyword_metrics` (write, paid via treg.to) — Google monthly volume, CPC, difficulty, intent and 12-month trend for up to 100 keywords. Without max_cost it returns the price and spends nothing; repeats within 30 days are free. Volumes are saved as keyword demand for missing_page tasks.
- `serp_snapshot` (write, paid via treg.to) — live Google results for one keyword: where the site ranks, who is above it, SERP features, and whether an AI Overview showed and linked the site (saved for `get_page`). Without max_cost it returns the price and spends nothing; repeats within a day are free.
- `log_change` (write) — record an SEO change that went live (title, content, redirect...) so its effect on clicks is judged 14 and 28 days later. Returns change_id for `get_verdict`.
- `ship_task` (write) — mark a task (T-12) shipped: logs the change and moves the task to measuring; the 28-day verdict closes it. Pass `expect` with the metric you aim to move (`ctr` for title or description work, `clicks` otherwise) and the change you expect.
- `record_ai_answers` (write) — save AI answers you collected: text, linked source URLs, model, status (ok, failed, timeout, signed_out; only ok counts in shares), brands in answer order with `recommended` where the answer advises one, `claims` for statements that contradict the site's `facts`. A repeat of the same prompt and engine in one hour replaces the earlier row.
- `suggest_ai_prompts` (write) — drafts of AI prompts from site context and top Search Console queries (choose, compare, alternatives, brand, how), plus `questions` you pass from sales, support or Reddit. Pass the ones you confirmed in `save`; wording already saved is skipped. Each saved prompt gets its nearest Google query and its demand.
- `send_feedback` — send a bug or a wish from your client; the owner reads it in the app. Optionally name the tool and the call it is about; no write scope needed.
- `pause_site` (write) — pause collection for one site, or resume it; a paused site keeps its data.

### Grow

- `update_backlink` (write) — add a host that links competitors to the backlink ledger, or change its status (proposed, submitted, live, skipped, rejected), note (which competitors it links), or `link_url`, the page that should carry the link; live links are re-checked weekly.
- `audit_url` — audit any public page without a connected site; the three most urgent fixes first. For the AI side, ask the assistants the owner's 3 main questions yourself and check whether the page is cited.
- In `run_query`: `seo.scoreboard` (clicks and striking-distance queries per page group, week over week), `seo.indexNowPushes`, `seo.launchSignals` (competitor launches on Hacker News, Product Hunt, Google News, read daily), `seo.backlinks`.
- Context keys: `page_groups` as `name: /path, /path` per line; `tracked_links` as `url -> expected landing` per line, checked daily with UTM kept; `indexnow_key`, the key served at `/<key>.txt`.

### Measure

- `get_verdict` — verdict on a logged change: helped, hurt, no_effect, inconclusive, or measuring with the day count. Clicks are judged against what the rest of the site predicts; title and description changes on CTR.
- `review_change` (write) — record what you did after a verdict: kept, reverted or iterated, with an optional comment.

## AI answers

What ChatGPT, Perplexity, Gemini, Claude, Copilot and Google AI Mode say about the site's market. The owner pays nothing for this path: you ask the assistants in a browser you control and send what you saw; the server stores and counts.

1. `suggest_ai_prompts`: write 8-20 prompts a buyer would type, mostly choice questions ("best X for Y", "X vs Y", "alternatives to X"), not only Search Console queries. Confirm them in `save`.
2. `get_ai_prompts_due`: at the start of a session or on your own schedule. Only the latest deadline per prompt × engine × locale is returned; missed runs do not pile up. `engines` is a comma-separated list; the default is chatgpt, perplexity, gemini, google_ai_mode. The response repeats the capture steps and limits in `data.capture`.
3. For each run: open the engine in a clean browser profile or a temporary chat, paste the prompt exactly, wait until the answer stops growing, open the sources panel, then read the answer text verbatim and every linked URL (sources as full URLs). With playwriter or Playwright that is: navigate, type the prompt, wait for the stop button to disappear, click "Sources", read the anchors.
4. `record_ai_answers` in batches. Use `status: signed_out`, `failed` or `timeout` when collection broke; never record an empty answer as `ok`, or the share looks like "AI does not mention us".
5. List the brands the answer names in order in `brands`; set `recommended` only where the answer advises the brand, not where it merely names it.

Limits to tell the owner: a logged-in account personalizes answers (send `logged_in` and `locale`); automated access to some assistants can break their terms and the risk is on the owner's account, so never solve captchas or hide automation; the server cannot tell a real answer from an invented one; one answer takes several browser steps, so 50 prompts × 4 engines is heavy for a subscription and the paid provider (treg.to key) is cheaper at that volume. With a provider key the server also collects ChatGPT and Google AI Mode answers by itself and waits a day when you deliver on time.

6. Wrong statements: for answers to brand prompts, compare the answer with `facts` from `get_site_context`. Send each mismatch in `claims` with `text`, a stable `fact_key` ("price", "free_plan") and `source_url`, the cited URL next to the statement if there is one. The server only counts; it does not read the text.
7. `get_ai_visibility` for the picture, then `prompt_id` for a miss. Tasks come from misses and wrong claims through `list_opportunities` (kinds ai_*): fix the page, `ship_task`, then collect the same prompts again with the same engines in the same collector. The 28-day verdict compares the share of runs that name or cite the site (or carry no wrong claim) before and after; fewer than 8 runs on a side, or a changed model or collector, is inconclusive. A site that is not in the answers because assistants cite only listings gets an ai_earn task before a new page: listings and existing pages are what assistants cite. For an ai_earn task whose threads are Reddit or forum posts (`get_ai_visibility` with `sources`), answer in the existing thread, on topic and with no ad; never start a new thread to promote the site. Listings are for the owner to submit.
8. Once a month compare `profiles` (G2, Capterra, GitHub, Product Hunt, directories) with `facts`; the board holds a task for it.

Brand prompts name the product or domain; the non-brand figure is the one that shows growth.

## Rules

- Read `rules` from `get_site_context` before acting: `never` is absolute; `ask` means create a task for the owner instead of acting.
- Empty data is not an error. A new install is backfilling for up to about 2 hours; say "still loading", not "failed".
- Read `data_status` in every response: `ok` is complete, `partial` means some sources are missing, `backfilling` means history is still loading.
- Write tools need the `write` scope; without it the error is `scope_missing`. Do not retry the same call hoping for a different answer.
- Pass `idempotency_key` on `log_change`, and reuse the same key when retrying the same change, so the server judges one change, not two.
- Several changes on one page in one day are judged together, not separately.
- A pull request not merged yet: `ship_task` or `log_change` with `pr` (its number) and no `deployed_at` logs a pending change whose clock starts at the merge, via the owner's workflow or a repeat call with `deployed_at`. Never merge it yourself.
- Search Console data lags 2-3 days. The last 2-3 days are always missing; never call that a drop.
- A paid tool is asked for its price first: call `keyword_metrics` or `serp_snapshot` without max_cost, tell the owner the price, spend only after they agree.
- Use `site` exactly as `list_sites` returns it. Omit it only when the key reads one site.
- Evidence ids (ev_...) expire with the conversation; expand them with `get_evidence` before quoting daily numbers.
- Before day 14 a change is `measuring`, not a result. Report it as measuring, and come back for the verdict.
- A missing_page task is at most 3 per site. Record more demand with `record_keyword_demand` or `keyword_metrics` and new missing_page tasks appear.
- A link_new_page task closes only after `ship_task` and a day of checks on the donor pages; do not expect it closed immediately.
- Prefer the ready tools. Use `run_query` only when you need a cut they lack (pages matching a pattern by month, a custom period) or the answer would take about ten calls. Aggregate in the code and return a small result; a failed run names the line to fix.
- Check `list_sites` before `add_site`; a site already added is already loading its history.

## Agent checklist

- [ ] `list_sites`; note the domains; never go outside them.
- [ ] `get_summary`; quote the baseline numbers to the owner.
- [ ] `list_alerts`; a broken source is fixed or named before any analysis.
- [ ] `list_opportunities`; pick the top task; `update_task` to `agent`.
- [ ] Ship one change for that task; verify it is live.
- [ ] `ship_task` or `log_change` with `idempotency_key`; note the change_id or task state.
- [ ] Day 14: `get_verdict`; report it. Day 28: `get_verdict`; then `review_change`.
- [ ] The owner asks why traffic moved: `explain_change`, quote the ranked causes.
- [ ] A page is missing from Google: `get_index_status` with its url before guessing why.
- [ ] Report only numbers that came from responses, and name the tool each number came from.

## Do not

- Do not invent domains, numbers, positions or volumes. Quote only what a response returned.
- Do not scrape Google or run rank-check scrapers. Use `serp_snapshot` and `keyword_metrics`, or the owner's own tools.
- Do not claim a change caused a movement without `explain_change` or `get_verdict`.
- Do not call `log_change` twice for the same change without the same `idempotency_key`.
- Do not work on a task another run holds; the `update_task` conflict names the holder.
- Do not ask the owner for API keys in chat; `connect_source` returns a page where the owner enters the key.
- Do not call `login_link` unprompted, and do not show the link to anyone but the owner.
- Do not mark a task shipped that is not actually live; `ship_task` starts the clock.
- Do not report `measuring` as a verdict, or guess a verdict before day 14.
- Do not add a site the owner did not choose, and do not add one that is already in `list_sites`.

END SKILL v1
