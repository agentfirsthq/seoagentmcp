# mcp

MCP server: read-tools over `@seoagentmcp/core/queries`, each answering with the `ToolResponse` envelope (summary, data, evidence ids, next_actions, cursor); `wire()` drops the fields left at their default before a client sees it. `buildServer(ctx)` feeds `createMcpHandler` in `apps/api`; `invoke()` backs the REST mirror `/v1/tools/:name`.
