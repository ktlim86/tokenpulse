---
story_id: story_0017
prd_ref: prd_0001
title: Dashboard Playwright journey
status: draft
story_points: 3
depends_on:
  - story_0016
sprint: 5
---

# Dashboard Playwright journey

## User or business value

As the owner, I need a browser check of the dashboard, so that the live metrics page is proven on the real artifact.

## Acceptance criteria

### Happy cases

- [ ] Opening `/` shows the live subagent count region and token breakdown region.
- [ ] The same spec passes `npx playwright test --repeat-each=3`.

### Unhappy cases

- [ ] With the server stopped, the spec fails with a connection error rather than a false pass.
- [ ] An empty snapshot shows the empty-state text.

### Safeguarding fail points

- [ ] The spec uses roles, labels, or visible text only.
- [ ] The spec contains no `waitForTimeout` or `sleep(` call.

## Outputs and owned paths

- outputs: dashboard end-to-end spec
- owned_paths:
  - `tests/e2e/dashboard.spec.ts`

## Verify command

`verify_cmd`: `npx playwright test tests/e2e/dashboard.spec.ts --repeat-each=3`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
