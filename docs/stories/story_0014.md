---
story_id: story_0014
prd_ref: prd_0001
title: Dashboard HTTP and SSE API
status: completed
story_points: 5
depends_on:
  - story_0001
  - story_0005
  - story_0010
sprint: 3
---

# Dashboard HTTP and SSE API

## User or business value

As the dashboard UI, I need snapshot and live event endpoints, so that the browser can show current metrics.

## Acceptance criteria

### Happy cases

- [x] `GET /api/snapshot` returns the locked snapshot JSON, including live subagent count and token breakdowns.
- [x] `GET /api/events` streams `metrics` events.

### Unhappy cases

- [x] A snapshot query failure returns HTTP 500 with `{ "error": "snapshot_failed" }`.
- [x] Binding to a host other than `127.0.0.1` fails before listen.

### Safeguarding fail points

- [x] API responses contain no prompt text.
- [x] The server refuses to start on `0.0.0.0`.

## Outputs and owned paths

- outputs: dashboard HTTP/SSE API
- owned_paths:
  - `src/dashboard/server.ts`
  - `tests/dashboard/server.test.ts`
  - `tests/integration/dashboard_bind.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/dashboard/server.test.ts && npm run test:integration -- tests/integration/dashboard_bind.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T06:37:05Z
- completed_at: 2026-12-26T06:38:06Z
- actual_duration: PT1M1S
- actual_vs_estimated: 5 story points; measured PT1M1S
