---
story_id: story_0011
prd_ref: prd_0001
title: Handle ingest and storage failures
status: draft
story_points: 5
depends_on:
  - story_0001
  - story_0005
sprint: 2
---

# Handle ingest and storage failures

## User or business value

As the owner, I need bad lines, busy SQLite, and Turso timeouts to stay visible, so that missing metrics are not silent.

## Acceptance criteria

### Happy cases

- [ ] A malformed JSONL line increments `rejected` and later valid lines still ingest.
- [ ] A Turso timeout keeps local SQLite writes and marks snapshot `remote_status` as `degraded`.

### Unhappy cases

- [ ] A line longer than `jsonl_max_line_bytes` is rejected without parse.
- [ ] SQLite busy after the retry budget returns a visible ingest error.

### Safeguarding fail points

- [ ] Failure logs contain no prompt text.
- [ ] Status-line reads still succeed from local SQLite while Turso is degraded.

## Outputs and owned paths

- outputs: failure handlers
- owned_paths:
  - `src/ingest/failures.ts`
  - `src/ingest/failures.test.ts`
  - `src/storage/sync.ts`
  - `src/storage/sync.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/ingest/failures.test.ts src/storage/sync.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
