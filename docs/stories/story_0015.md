---
story_id: story_0015
prd_ref: prd_0001
title: Grok Bot MCP metrics server
status: draft
story_points: 5
depends_on:
  - story_0001
  - story_0005
sprint: 3
---

# Grok Bot MCP metrics server

## User or business value

As Grok Bot, I need MCP tools for live snapshots, historical queries, and Cloud Agent run logs, so that outer runs join the same metrics store.

## Acceptance criteria

### Happy cases

- [ ] `tokenpulse_live_snapshot` returns the locked snapshot object.
- [ ] `tokenpulse_log_cloud_run` upserts one Cloud VM run by `run_id`.

### Unhappy cases

- [ ] `tokenpulse_query_usage` with `from` > `to` returns `{ "error": "invalid_range" }`.
- [ ] `tokenpulse_log_cloud_run` with a missing `session_id` returns `{ "error": "invalid_cloud_run" }`.

### Safeguarding fail points

- [ ] MCP tools never return prompt text.
- [ ] Retrying `tokenpulse_log_cloud_run` with the same payload leaves one row.

## Outputs and owned paths

- outputs: MCP server
- owned_paths:
  - `src/mcp/server.ts`
  - `tests/mcp/server.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/mcp/server.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
