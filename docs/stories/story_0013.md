---
story_id: story_0013
prd_ref: prd_0001
title: Native status line scripts
status: completed
story_points: 3
depends_on:
  - story_0005
  - story_0012
sprint: 3
---

# Native status line scripts

## User or business value

As the owner, I need Grok Build and Claude Code status lines to show live TokenPulse totals, so that spend is visible without opening the dashboard.

## Acceptance criteria

### Happy cases

- [x] The Grok Build status-line command prints one line with input, output, reasoning, and live subagent count.
- [x] The Claude Code `statusLine` command prints the same metrics from the same database.

### Unhappy cases

- [x] Missing database prints a short unavailable marker and exits 0.
- [x] Malformed status-line stdin still prints stored totals.

### Safeguarding fail points

- [x] Status-line scripts do not write hook stdin prompt fields to disk.

## Outputs and owned paths

- outputs: status line commands
- owned_paths:
  - `src/statusline/render.ts`
  - `tests/statusline/render.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/statusline/render.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T06:36:30Z
- completed_at: 2026-12-26T06:37:00Z
- actual_duration: PT30S
- actual_vs_estimated: 3 story points; measured PT30S
