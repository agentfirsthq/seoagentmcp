# seoagentmcp

[![CI](https://github.com/agentfirsthq/seoagentmcp/actions/workflows/ci.yml/badge.svg)](https://github.com/agentfirsthq/seoagentmcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Open-source agentic SEO platform and MCP server, self-hosted on your own Cloudflare account. Your AI agent (Claude Code, Cursor, Codex, ChatGPT) reads your Google Search Console, Bing, GA4 and analytics data over MCP, ships a fix to grow search traffic, and gets a verdict 14 and 28 days later on whether it worked.**

[Website](https://seoagentmcp.com) · [Docs](https://docs.seoagentmcp.com) · [MCP tools](https://docs.seoagentmcp.com/reference/tools) · [Search Console MCP](https://seoagentmcp.com/google-search-console-mcp/) · [SEO skills](https://github.com/agentfirsthq/agentic-seo-skills)

![Tasks: what waits for you and what your agent is working on, across all your sites](docs/screenshots/tasks.webp)

- **All your sources in one place.** Google Search Console, Bing Webmaster Tools, Google Analytics 4, Umami, Cloudflare analytics, Chrome UX Report, AI crawler fetches and visits from AI assistants, collected every hour.
- **Why it moved, with evidence.** Drops and gains come with their likely cause, a confidence and the rows behind it.
- **A task list the agent works through.** Pages one step from page 1, missing pages for queries you already show up for, links to new pages, broken sources.
- **A verdict for every change.** The agent logs what it shipped; at day 14 and 28 the page is measured against the rest of the site: helped, hurt, no effect or inconclusive.
- **AI search visibility (GEO).** Which questions ChatGPT, Perplexity, Gemini and Claude answer without you, which AI crawlers read your pages, and how many visits AI assistants send.
- **Dashboards the agent builds.** Ask for a weekly view in plain words; the agent builds it from the same data.
- **Yours.** One Worker, one D1 database and one queue in your Cloudflare account. MIT.

## Contents

- [Quick start](#quick-start)
- [Connect your agent](#connect-your-agent)
- [MCP tools](#mcp-tools)
- [Skills](#skills)
- [Screens](#screens)
- [How it works](#how-it-works)
- [Development](#development)
- [FAQ](#faq)
- [More from agentfirsthq](#more-from-agentfirsthq)

## Quick start

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/agentfirsthq/seoagentmcp)

1. Press the button. It installs one Worker with its D1 database and queue into your Cloudflare account; the form asks for nothing.
2. Open the Worker address within an hour, pick an email and password, and press **Make it mine**.
3. Connect your agent with the command the onboarding prints.
4. Tell the agent to set it up. It connects Search Console, adds the sites you pick, and sends you a link whenever a source needs a key.

By hand:

```bash
pnpm i && pnpm run deploy
```

Upgrades, Worker variables and troubleshooting: [self-hosting](apps/docs/docs/self-hosting.mdx).

## Connect your agent

The MCP endpoint is `https://<your-worker>/mcp`. Sign-in goes through OAuth in the browser; headless agents use an API key from **Settings → API keys**.

![Onboarding: connect Claude Code, Cursor, Codex or ChatGPT with one command](docs/screenshots/agent.webp)

Claude Code:

```bash
claude mcp add --transport http seoagentmcp https://<your-worker>/mcp
```

Cursor, in `mcp.json`:

```json
{
  "mcpServers": {
    "seoagentmcp": { "url": "https://<your-worker>/mcp" }
  }
}
```

Codex:

```bash
codex mcp add seoagentmcp --url https://<your-worker>/mcp && codex mcp login seoagentmcp
```

ChatGPT: **Settings → Connectors → Add**, the same URL.

Then send the agent:

```text
Set up seoagentmcp for me: call setup_status, then walk me through the next steps and ask before you change anything.
```

## MCP tools

| Group | Tools |
|---|---|
| Setup | `whoami` `read_product_guide` `setup_status` `list_properties` `add_site` `connect_source` `import_site_data` `login_link` |
| Read | `list_sites` `get_summary` `get_site_context` `get_page` `get_pages` `get_queries` `get_index_status` `compare_periods` `run_query` `list_alerts` `get_evidence` `list_changes` `get_usage` `get_ai_visibility` `get_ai_prompts_due` |
| Diagnose | `list_opportunities` `explain_change` |
| Act | `claim_task` `ship_task` `log_change` `set_site_context` `pause_site` `send_feedback` `keyword_metrics` `serp_snapshot` `record_keyword_demand` `record_ai_answers` `suggest_ai_prompts` |
| Measure | `get_verdict` `review_change` |

Arguments, responses and prices: [tools reference](apps/docs/docs/reference/tools.md). Paid market data (keyword volumes, SERP snapshots) is optional, returns its price before it spends anything, and stops at the limit you set in **Settings → Limits**.

## Skills

Ready-made workflows for the agent. Each one ends in a shipped change or one line saying nothing needs doing.

| Skill | Use when |
|---|---|
| [diagnose-drop](skills/diagnose-drop/SKILL.md) | Clicks fell on a site or a page |
| [quick-wins](skills/quick-wins/SKILL.md) | You want more traffic soon |
| [did-it-work](skills/did-it-work/SKILL.md) | A logged change reached day 14 or 28 |
| [weekly-review](skills/weekly-review/SKILL.md) | Once a week |
| [agent-loop](skills/agent-loop/SKILL.md) | The agent runs on its own, from a schedule or an alert |

```bash
npx skills add agentfirsthq/seoagentmcp
```

Claude Code plugin: `/plugin marketplace add agentfirsthq/seoagentmcp`, then `/plugin install seoagentmcp@seoagentmcp`. More in [skills/](skills/README.md).

## Screens

![A site: clicks, impressions, CTR and position, clicks per day, what needs attention, recent changes and source health](docs/screenshots/site.webp)

| | |
|---|---|
| ![A dashboard the agent built from a one-line prompt](docs/screenshots/dashboard.webp) | ![A page: queries, visits from AI assistants, AI crawler fetches and changes on the page](docs/screenshots/page.webp) |
| A dashboard the agent built from one prompt | A page with its queries, AI visits and crawler fetches |

The screens show the fictional demo data that ships with the repository.

## How it works

```text
data → why it moved → task → the agent ships the change → log_change → verdict at day 14 and 28
```

An hourly cron collects every source into D1. Core turns the rows into alerts, opportunities and tasks, each with the evidence behind it. The agent reads them over MCP, makes the change in your site's repository and logs it. The verdict divides the page's movement by how the rest of the site moved over the same days, so a site-wide rise does not count as a win. Details: [verdicts](apps/docs/docs/concepts/verdicts.mdx).

```text
apps/
  api/        the Worker: MCP, REST, auth, cron and queue consumers
  web/        the app (React, TanStack Router)
  docs/       user docs and the screenshot generator
  site/       marketing site (Astro)
packages/
  core/       collectors, reports, alerts, tasks, verdicts
  db/         Drizzle schema for D1
  mcp/        MCP tools
  explain/    rules that explain a traffic change
  contracts/  shared types and the demo fixtures
  auth/ ui/
skills/       agent workflows
```

## Development

Node and pnpm versions are pinned in `.node-version` and `package.json`.

```bash
pnpm i
pnpm db:reset   # fresh local D1 with an example site
pnpm dev        # the app on demo fixtures; DATA_SOURCE=db pnpm dev reads the local D1
pnpm check      # biome, typecheck, tests
```

The schema lives in `packages/db/src/schema.ts`; `pnpm db:generate` writes the migration.

## FAQ

**Does it write content for me?** No. Your agent does the writing in your site's repository. seoagentmcp gives it the data, the cause and the verdict.

**Which agent do I need?** Any MCP client: Claude Code, Cursor, Codex, ChatGPT and others. The skills also run without the MCP, on data you paste.

**Where is my data?** In your own D1 database. It goes nowhere except the sources you connect.

**Is it a Google Search Console MCP server?** Yes, and more: Search Console is one source next to Bing, GA4, Umami, Cloudflare and CrUX. The agent gets history beyond the 16 months Search Console keeps, the cause of each drop and a verdict for each change.

**Does it track AI search (ChatGPT, Perplexity, Gemini)?** It records which questions AI assistants answer and whether your site is cited, counts AI crawler fetches from Cloudflare logs, and counts visits from AI assistants from your analytics.

**How is it different from [agentic-seo-skills](https://github.com/agentfirsthq/agentic-seo-skills)?** The skills audit a site from its HTML and fix what they find, with no install. seoagentmcp runs all the time on your own data, keeps history and judges every change. They work well together.

**What does it cost?** The code is free. You pay Cloudflare for what the Worker uses, and the market-data provider for paid calls you approve.

## More from agentfirsthq

Open-source tools for the agent era, each one self-hosted and driven by your AI agent over MCP.

| Project | What it does |
|---|---|
| [agentic-seo-skills](https://github.com/agentfirsthq/agentic-seo-skills) | 30 SEO and AI search (GEO/AEO) skills for Claude Code, Codex, Cursor and Gemini CLI |
| [statsmcp](https://github.com/agentfirsthq/statsmcp) | Self-hosted PostHog alternative on Cloudflare Workers: product analytics with an MCP server |
| [sendmcp](https://github.com/agentfirsthq/sendmcp) | Resend-compatible email API and MCP server on your own Cloudflare |
| [ranklens](https://github.com/agentfirsthq/ranklens) | App Store keyword rankings for your apps and competitors, on Cloudflare Workers + D1 |
| [jobsearchos](https://github.com/agentfirsthq/jobsearchos) | Self-hosted AI job search assistant and application tracker |
| [jobtrawl](https://github.com/agentfirsthq/jobtrawl) | Remote job aggregator: 28 boards and ATS career pages in one table |
| [agenticjobs-mcp](https://github.com/agentfirsthq/agenticjobs-mcp) | MCP server for remote AI engineering jobs |

## License

MIT, see [LICENSE](LICENSE).
