---
story_id: story_0007
prd_ref: prd_0001
title: Claude Code adapter
status: completed
story_points: 8
depends_on:
  - story_0003
  - story_0004
sprint: 1
---

# Claude Code adapter

## User or business value

As the owner, I need Claude Code hooks, OpenTelemetry, and transcripts parsed into metrics, so that Claude spend sits beside Grok Build spend.

## Acceptance criteria

### Happy cases

- [x] A documented Claude `SubagentStart` hook becomes a `subagent_start` event.
- [x] A documented `claude_code.api_request` record stores exact input, output, cache read, and cache creation tokens.
- [x] A documented Claude MCP tool result becomes an `mcp_call` with server and tool names when present, and with payload text discarded.
- [x] A documented Claude skill activation becomes a `skill_usage` with skill name only.
- [x] When a documented tools list exposes an MCP schema, `schema_overhead_tokens` is stored and the schema text is discarded.

### Unhappy cases

- [x] Missing thinking tokens leave `reasoning_tokens` `NULL` unless a later measured estimator exists.
- [x] A malformed hook payload returns an empty event list.

### Safeguarding fail points

- [x] The adapter never reads Claude credential files or session cookies.
- [x] Transcript message text is discarded after metrics extraction.

## Outputs and owned paths

- outputs: Claude Code adapter
- owned_paths:
  - `src/adapters/claude_code.ts`
  - `tests/adapters/claude_code.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/adapters/claude_code.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T05:20:00Z
- completed_at: 2026-12-26T05:20:31Z
- actual_duration: PT31S
- actual_vs_estimated: 8 story points; measured PT31S
