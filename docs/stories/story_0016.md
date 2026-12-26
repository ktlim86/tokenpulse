---
story_id: story_0016
prd_ref: prd_0001
title: Local web dashboard UI
status: completed
story_points: 8
depends_on:
  - story_0014
sprint: 4
---

# Local web dashboard UI

## User or business value

As the owner, I need a local page with live subagent count, ticking durations, a concurrency chart, and token breakdowns, so that I can see where spend goes.

## Acceptance criteria

### Happy cases

- [x] The page shows live parallel subagent count and ticking durations from Server-Sent Events.
- [x] The page shows a concurrency time-series chart and per-agent, thinking, MCP, and skill token breakdowns.

### Unhappy cases

- [x] An empty database shows an empty state, not a blank page.
- [x] An SSE error shows a visible reconnect message.

### Safeguarding fail points

- [x] The page loads only from `127.0.0.1`.
- [x] The page never renders prompt or code text.

## Outputs and owned paths

- outputs: dashboard HTML, CSS, and browser script
- owned_paths:
  - `src/dashboard/ui/page.ts`
  - `tests/dashboard/ui/page.test.ts`
  - `src/dashboard/ui/assets/dashboard.css`
  - `src/dashboard/ui/assets/dashboard.js`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/dashboard/ui/page.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T13:29:09Z
- completed_at: 2026-12-26T13:34:10Z
- actual_duration: PT5M1S
- actual_vs_estimated: 8 story points; measured PT5M1S
