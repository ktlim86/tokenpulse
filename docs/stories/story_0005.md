---
story_id: story_0005
prd_ref: prd_0001
title: Idempotent ingest writer
status: draft
story_points: 5
depends_on:
  - story_0001
  - story_0002
  - story_0004
sprint: 1
---

# Idempotent ingest writer

## User or business value

As the owner, I need each normalized event written once, so that retries and hook replays do not inflate spend.

## Acceptance criteria

### Happy cases

- [ ] A `token_usage` event inserts one row keyed by the locked `usage_id`.
- [ ] `mcp_call` and `skill_usage` events insert one row each keyed by their locked ids.
- [ ] Replaying the same event leaves row counts unchanged.
- [ ] When an OpenTelemetry `token_usage` row already exists for a `request_id`, a later hook or transcript event with that `request_id` does not insert a second token row.

### Unhappy cases

- [ ] An event missing `session_id` is rejected and counted.
- [ ] A write against a closed database returns a visible error.

### Safeguarding fail points

- [ ] Ingest writes only redacted metrics fields.
- [ ] A partial multi-row write rolls back.

## Outputs and owned paths

- outputs: ingest writer
- owned_paths:
  - `src/ingest/apply.ts`
  - `src/ingest/apply.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/ingest/apply.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
