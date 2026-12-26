---
story_id: story_0006
prd_ref: prd_0001
title: Grok Build adapter
status: draft
story_points: 8
depends_on:
  - story_0003
  - story_0004
sprint: 1
---

# Grok Build adapter

## User or business value

As the owner, I need Grok Build hooks, OpenTelemetry, and transcripts parsed into metrics, so that CLI, Desktop, and Cloud VM runs show up in TokenPulse.

## Acceptance criteria

### Happy cases

- [ ] A documented Grok `SubagentStart` hook becomes a `subagent_start` event.
- [ ] A documented `grok_code.api_request` record with `reasoning_tokens` sets `reasoning_source` to `exact`.
- [ ] A documented `grok_code.tool_result` MCP event becomes an `mcp_call` with tool name and duration, and with payload text discarded.
- [ ] A documented `grok_code.skill_activated` event becomes a `skill_usage` with skill name only.
- [ ] When a documented tools list exposes an MCP schema, `schema_overhead_tokens` is stored and the schema text is discarded.

### Unhappy cases

- [ ] An unknown hook event name is ignored and counted rejected.
- [ ] A transcript line without usage fields yields no token row.

### Safeguarding fail points

- [ ] The adapter never reads Grok credential files.
- [ ] Prompt fields on `grok_code.user_prompt` are discarded.

## Outputs and owned paths

- outputs: Grok Build adapter
- owned_paths:
  - `src/adapters/grok_build.ts`
  - `src/adapters/grok_build.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/adapters/grok_build.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
