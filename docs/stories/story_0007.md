---
story_id: story_0007
prd_ref: prd_0001
title: Claude Code adapter
status: draft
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

- [ ] A documented Claude `SubagentStart` hook becomes a `subagent_start` event.
- [ ] A documented `claude_code.api_request` record stores exact input, output, cache read, and cache creation tokens.
- [ ] A documented Claude MCP tool result becomes an `mcp_call` with server and tool names when present, and with payload text discarded.
- [ ] A documented Claude skill activation becomes a `skill_usage` with skill name only.
- [ ] When a documented tools list exposes an MCP schema, `schema_overhead_tokens` is stored and the schema text is discarded.

### Unhappy cases

- [ ] Missing thinking tokens leave `reasoning_tokens` `NULL` unless a later measured estimator exists.
- [ ] A malformed hook payload returns an empty event list.

### Safeguarding fail points

- [ ] The adapter never reads Claude credential files or session cookies.
- [ ] Transcript message text is discarded after metrics extraction.

## Outputs and owned paths

- outputs: Claude Code adapter
- owned_paths:
  - `src/adapters/claude_code.ts`
  - `src/adapters/claude_code.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/adapters/claude_code.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
