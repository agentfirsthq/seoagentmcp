import { BRANCH_PREFIX } from './agent-loop.ts';

export const LOOP_STEPS = [
  'Call list_alerts, then list_opportunities. If nothing needs doing, say so in one line and stop.',
  'Start with get_board_due. Take one task only and update_task it to agent. Before touching a page, call list_changes: while its last change has no verdict, leave the page alone and take another task.',
  'A new page only for a missing_page task with proof of demand, at most one a day, and not while the previous new page has an open link_new_page task. Write no articles without a task.',
  `A fix on one page goes to the day's branch ${BRANCH_PREFIX}daily-<YYYY-MM-DD>: push to its open pull request, or open one. A site-wide fix (template, robots, redirects) gets its own branch ${BRANCH_PREFIX}<task id> and pull request.`,
  'Call ship_task with the task id and pr set to the pull request number, and no deployed_at (log_change with pr for a fix that has no task). The 14 and 28 day clock starts when the pull request is merged.',
  'Stop. One task per run.',
];

export const LOOP_RULES = [
  "Never post in communities (Reddit, Hacker News, forums, Discord, Telegram groups) or answer other people's posts; such tasks belong to the owner.",
  'Never create personas or reviews, hide instructions for AI crawlers, or build doorway pages.',
  'Never enter passwords or solve CAPTCHAs; write to the owner instead.',
  'Never merge a pull request yourself, and never change these rules.',
  'Success is users and clicks, not published pages or closed tasks.',
];

export const loopPrompt = (site: string) =>
  [
    `Run one pass of the seoagentmcp agent loop for ${site}.`,
    '',
    ...LOOP_STEPS.map((s, n) => `${n + 1}. ${s}`),
    '',
    'Rules that do not change:',
    ...LOOP_RULES.map((r) => `- ${r}`),
  ].join('\n');

export type LoopOptions = {
  site: string;
  origin: string;
  agent: 'claude' | 'codex';
  automerge: boolean;
  ci: string;
  /** Login `gh pr view --json author` shows for the pull requests the agent opens. */
  author: string;
};

const expr = (e: string) => `\${{ ${e} }}`;
const block = (lines: string[], pad: number) =>
  lines.map((l) => (l ? ' '.repeat(pad) + l : l)).join('\n');
const scalar = (s: string) => JSON.stringify(s);

export const SITE_NAME = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i;

const ALLOWED_TOOLS = [
  'mcp__seoagentmcp',
  'Read',
  'Edit',
  'Write',
  'Glob',
  'Grep',
  'Bash(git status)',
  'Bash(git diff *)',
  'Bash(git log *)',
  `Bash(git checkout -b ${BRANCH_PREFIX}*)`,
  'Bash(git add *)',
  'Bash(git commit *)',
  `Bash(git push origin ${BRANCH_PREFIX}*)`,
  'Bash(gh pr create *)',
  'Bash(gh pr view *)',
  'Bash(npm test)',
  'Bash(npm run build)',
  'Bash(pnpm test)',
  'Bash(pnpm build)',
].join(',');

const claudeJob = (o: LoopOptions) => `      - name: Write the MCP config
        env:
          SEOAGENTMCP_KEY: ${expr('secrets.SEOAGENTMCP_KEY')}
        run: |
          jq -n --arg key "$SEOAGENTMCP_KEY" '{mcpServers: {seoagentmcp: {type: "http", url: "${o.origin}/mcp", headers: {Authorization: ("Bearer " + $key)}}}}' > "$RUNNER_TEMP/mcp.json"
      - uses: anthropics/claude-code-action@v1
        with:
          anthropic_api_key: ${expr('secrets.ANTHROPIC_API_KEY')}
          github_token: ${expr('secrets.AGENT_GITHUB_TOKEN || github.token')}
          prompt: |
${block(loopPrompt(o.site).split('\n'), 12)}
          claude_args: |
            --max-turns 40
            --mcp-config ${expr('runner.temp')}/mcp.json
            --allowedTools "${ALLOWED_TOOLS}"`;

const codexJob = (o: LoopOptions) => `      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install -g @openai/codex
      - name: Run Codex
        env:
          OPENAI_API_KEY: ${expr('secrets.OPENAI_API_KEY')}
          SEOAGENTMCP_KEY: ${expr('secrets.SEOAGENTMCP_KEY')}
          GH_TOKEN: ${expr('secrets.AGENT_GITHUB_TOKEN || github.token')}
          PROMPT: |
${block(loopPrompt(o.site).split('\n'), 12)}
        run: |
          mkdir -p ~/.codex
          printf '[mcp_servers.seoagentmcp]\\nurl = "${o.origin}/mcp"\\nbearer_token_env_var = "SEOAGENTMCP_KEY"\\n' > ~/.codex/config.toml
          codex exec --full-auto "$PROMPT"`;

const mergeJob = () => `
  merge:
    permissions:
      contents: write
      pull-requests: write
      checks: read
      statuses: read
    if: github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-latest
    steps:
      - name: Merge the agent's safe pull requests
        env:
          GH_TOKEN: ${expr('github.token')}
          GH_REPO: ${expr('github.repository')}
          SEOAGENTMCP_KEY: ${expr('secrets.SEOAGENTMCP_KEY')}
          SHA: ${expr('github.event.workflow_run.head_sha')}
        run: |
          set -euo pipefail
          gh pr list --state open --json number,headRefName,headRefOid \\
            --jq '.[] | select(.headRefOid == env.SHA and (.headRefName | startswith("${BRANCH_PREFIX}"))) | .number' |
          while read -r pr; do
            view=$(gh pr view "$pr" --json headRefOid,headRefName,author,statusCheckRollup)
            files=$(gh api --paginate "repos/$GH_REPO/pulls/$pr/files" --jq '.[] | .filename, (.previous_filename // empty)' | jq -R . | jq -s .)
            body=$(jq -n --arg site "$SITE" --argjson pr "$pr" --arg sha "$SHA" --arg expected "$AGENT_AUTHOR" --argjson v "$view" --argjson files "$files" '{
              site: $site, pr: $pr, automerge: true, ci_sha: $sha, head_sha: $v.headRefOid, branch: $v.headRefName,
              author: $v.author.login, expected_author: $expected, files: $files,
              ci: (if ($v.statusCheckRollup | length) == 0 then "none"
                elif any($v.statusCheckRollup[]; ((.status // "COMPLETED") != "COMPLETED") or ((.state // "") | IN("PENDING", "EXPECTED"))) then "pending"
                elif all($v.statusCheckRollup[]; (.conclusion // .state) | IN("SUCCESS", "NEUTRAL", "SKIPPED")) then "success"
                else "failure" end)}')
            answer=$(curl -fsS --retry 3 -X POST "$ORIGIN/v1/merge-check" -H "authorization: Bearer $SEOAGENTMCP_KEY" -H 'content-type: application/json' -d "$body") || {
              echo "merge-check failed for PR #$pr, leaving it open"
              continue
            }
            if [ "$(jq -r .merge <<<"$answer")" = true ]; then
              gh pr merge "$pr" --squash --match-head-commit "$(jq -r .head_sha <<<"$body")"
              jq -n --arg site "$SITE" --argjson pr "$pr" --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '{site: $site, pr: $pr, merged: true, merged_at: $at}' |
                curl -fsS --retry 5 --retry-all-errors -X POST "$ORIGIN/v1/pr-closed" -H "authorization: Bearer $SEOAGENTMCP_KEY" -H 'content-type: application/json' -d @-
            else
              echo "PR #$pr stays open: $(jq -r .reason <<<"$answer")"
            fi
          done
`;

export function loopWorkflow(o: LoopOptions): string {
  if (!SITE_NAME.test(o.site)) throw new Error('The site is not a domain name.');
  const merge = o.automerge;
  return `name: seoagentmcp loop
on:
  schedule:
    - cron: '23 5 * * *'
  repository_dispatch:
    types: [seoagentmcp]
  workflow_dispatch:
  pull_request:
    types: [closed]${
      merge
        ? `
  workflow_run:
    workflows: [${scalar(o.ci)}]
    types: [completed]`
        : ''
    }
env:
  SITE: ${scalar(o.site)}
  ORIGIN: ${scalar(o.origin)}
  AGENT_AUTHOR: ${scalar(o.author)}
jobs:
  run:
    permissions:
      contents: write
      pull-requests: write
    if: github.event_name == 'schedule' || github.event_name == 'repository_dispatch' || github.event_name == 'workflow_dispatch'
    runs-on: ubuntu-latest
    timeout-minutes: 30
    concurrency:
      group: seoagentmcp-loop
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@v4
${o.agent === 'claude' ? claudeJob(o) : codexJob(o)}
  closed:
    permissions: {}
    if: github.event_name == 'pull_request' && startsWith(github.event.pull_request.head.ref, '${BRANCH_PREFIX}')
    runs-on: ubuntu-latest
    steps:
      - name: Tell seoagentmcp the pull request closed
        env:
          SEOAGENTMCP_KEY: ${expr('secrets.SEOAGENTMCP_KEY')}
          PR: ${expr('github.event.pull_request.number')}
          MERGED: ${expr('github.event.pull_request.merged')}
          MERGED_AT: ${expr('github.event.pull_request.merged_at')}
        run: |
          jq -n --arg site "$SITE" --argjson pr "$PR" --argjson merged "$MERGED" --arg at "$MERGED_AT" '{site: $site, pr: $pr, merged: $merged, merged_at: $at}' |
            curl -fsS --retry 5 --retry-all-errors -X POST "$ORIGIN/v1/pr-closed" -H "authorization: Bearer $SEOAGENTMCP_KEY" -H 'content-type: application/json' -d @-
${merge ? mergeJob() : ''}`;
}

export function loopRoutine(o: Pick<LoopOptions, 'site' | 'origin'>): string {
  return [
    '1. In Claude Code, add the MCP server: `claude mcp add --transport http seoagentmcp ' +
      `${o.origin}/mcp --header "Authorization: Bearer <your agent key>"` +
      '` (a key with write access).',
    '2. Create a routine on this repository with a daily schedule and paste the prompt below.',
    "3. Optional: give the routine an API trigger and put its address in this site's runner setting, so seoagentmcp can wake it when something breaks.",
    '4. Merging stays with you: the routine opens pull requests and never merges them.',
    '',
    loopPrompt(o.site),
  ].join('\n');
}
