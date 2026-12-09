# db

Drizzle schema (SQLite dialect) for D1: sites, hosts, sources, the three GSC grains, changes, verdicts, tasks and alerts. One database per installation. `pnpm db:generate` rewrites the single `0000` migration; `pnpm db:migrate` applies it to the local D1 that `wrangler dev`, `vite dev`, scripts and tests share (`@seoagentmcp/db/local`).
