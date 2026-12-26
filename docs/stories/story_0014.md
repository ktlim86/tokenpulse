---
story_id: story_0014
prd_ref: prd_0001
title: Dashboard HTTP and SSE API
status: draft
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

- [ ] `GET /api/snapshot` returns the locked snapshot JSON, including live subagent count and token breakdowns.
- [ ] `GET /api/events` streams `metrics` events.

### Unhappy cases

- [ ] A snapshot query failure returns HTTP 500 with `{ "error": "snapshot_failed" }`.
- [ ] Binding to a host other than `127.0.0.1` fails before listen.

### Safeguarding fail points

- [ ] API responses contain no prompt text.
- [ ] The server refuses to start on `0.0.0.0`.

## Outputs and owned paths

- outputs: dashboard HTTP/SSE API
- owned_paths:
  - `src/dashboard/server.ts`
  - `tests/dashboard/server.test.ts`
  - `tests/integration/dashboard_bind.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/dashboard/server.test.ts && npm run test:integration -- tests/integration/dashboard_bind.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
