---
story_id: story_0011
prd_ref: prd_0001
title: Handle ingest and storage failures
status: completed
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

- [x] A malformed JSONL line increments `rejected` and later valid lines still ingest.
- [x] A Turso timeout keeps local SQLite writes and marks snapshot `remote_status` as `degraded`.

### Unhappy cases

- [x] A line longer than `jsonl_max_line_bytes` is rejected without parse.
- [x] SQLite busy after the retry budget returns a visible ingest error.

### Safeguarding fail points

- [x] Failure logs contain no prompt text.
- [x] Status-line reads still succeed from local SQLite while Turso is degraded.

## Outputs and owned paths

- outputs: failure handlers
- owned_paths:
  - `src/ingest/failures.ts`
  - `tests/ingest/failures.test.ts`
  - `src/storage/sync.ts`
  - `tests/storage/sync.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/ingest/failures.test.ts tests/storage/sync.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T05:46:26Z
- completed_at: 2026-12-26T05:46:58Z
- actual_duration: PT32S
- actual_vs_estimated: 5 story points; measured PT32S
