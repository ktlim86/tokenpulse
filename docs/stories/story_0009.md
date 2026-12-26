---
story_id: story_0009
prd_ref: prd_0001
title: Deduplicate Grok and Claude hooks
status: draft
story_points: 5
depends_on:
  - story_0005
  - story_0006
  - story_0007
sprint: 2
---

# Deduplicate Grok and Claude hooks

## User or business value

As the owner, I need `[compat.claude]` double fires collapsed, so that one tool call is not counted twice.

## Acceptance criteria

### Happy cases

- [ ] Two events with the same `tool_use_id` and event name inside `dedup_window_ms` produce one stored row.
- [ ] Totals after the second event equal totals after the first.

### Unhappy cases

- [ ] Two events with different `tool_use_id` values both store.
- [ ] Events outside the window both store.

### Safeguarding fail points

- [ ] Dedup uses ids, event names, cwd, and time only. It does not compare prompt text.

## Outputs and owned paths

- outputs: hook dedup
- owned_paths:
  - `src/ingest/dedup.ts`
  - `src/ingest/dedup.test.ts`
  - `tests/integration/hook_dedup.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/ingest/dedup.test.ts && npm run test:integration -- tests/integration/hook_dedup.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
