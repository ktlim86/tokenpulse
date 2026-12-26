---
story_id: story_0010
prd_ref: prd_0001
title: Track live subagent runs
status: completed
story_points: 5
depends_on:
  - story_0005
  - story_0006
  - story_0007
sprint: 2
---

# Track live subagent runs

## User or business value

As the owner, I need live subagent count, ticking duration, and history, so that I can see parallel spend while it happens.

## Acceptance criteria

### Happy cases

- [x] `SubagentStart` creates a `running` row and increases live count by 1.
- [x] `SubagentStop` sets `completed`, writes `duration_ms`, and decreases live count by 1.

### Unhappy cases

- [x] A stop without a start creates an `orphaned` history row and does not go negative on live count.
- [x] A second start for the same `run_id` does not create a second running row.

### Safeguarding fail points

- [x] Live duration is computed at read time and is not written on a timer.

## Outputs and owned paths

- outputs: subagent run tracker
- owned_paths:
  - `src/runs/subagents.ts`
  - `tests/runs/subagents.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/runs/subagents.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T05:46:04Z
- completed_at: 2026-12-26T05:46:24Z
- actual_duration: PT20S
- actual_vs_estimated: 5 story points; measured PT20S
