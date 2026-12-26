---
story_id: story_0010
prd_ref: prd_0001
title: Track live subagent runs
status: draft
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

- [ ] `SubagentStart` creates a `running` row and increases live count by 1.
- [ ] `SubagentStop` sets `completed`, writes `duration_ms`, and decreases live count by 1.

### Unhappy cases

- [ ] A stop without a start creates an `orphaned` history row and does not go negative on live count.
- [ ] A second start for the same `run_id` does not create a second running row.

### Safeguarding fail points

- [ ] Live duration is computed at read time and is not written on a timer.

## Outputs and owned paths

- outputs: subagent run tracker
- owned_paths:
  - `src/runs/subagents.ts`
  - `src/runs/subagents.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/runs/subagents.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
