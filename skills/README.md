# skills

Agent workflows on top of the seoagentmcp MCP tools. Each one does one job and ends in a change plus `log_change` or `ship_task`, or in one line saying nothing needs doing. Not in a report.

| Skill | Use when | Ends with |
|---|---|---|
| [diagnose-drop](diagnose-drop/SKILL.md) | Clicks fell on a site or a page | The cause with its confidence, one fix logged |
| [quick-wins](quick-wins/SKILL.md) | The owner wants more traffic soon | 3 pages to protect, 3 to push, the first one shipped |
| [did-it-work](did-it-work/SKILL.md) | A logged change reached day 14 or 28 | The verdict and `review_change` |
| [weekly-review](weekly-review/SKILL.md) | Once a week | One line per site, due verdicts closed, at most 3 changes to approve |
| [agent-loop](agent-loop/SKILL.md) | An agent runs on its own, from a schedule or an alert | One task shipped as a pull request and logged, or one line saying nothing needs doing |

## Install

Any agent that reads `SKILL.md`, with [skills.sh](https://skills.sh):

```bash
npx skills add agentfirsthq/seoagentmcp
```

Claude Code, as a plugin marketplace:

```bash
/plugin marketplace add agentfirsthq/seoagentmcp
/plugin install seoagentmcp@seoagentmcp
```

Or copy a folder into your agent's skills directory.

The skills call the MCP server of your own install at `https://<your-worker>/mcp`; add it to your agent first (the README at the repository root shows how). Without it they still run, on data you paste, and say what the connection would add.

For general SEO work (audits, schema, content, AI crawler access) see [agentic-seo-skills](https://github.com/agentfirsthq/agentic-seo-skills).

The full tool reference and call order: [SKILL.md](../apps/site/public/SKILL.md) and [seoagentmcp.com/docs/tools](https://seoagentmcp.com/docs/tools/).
