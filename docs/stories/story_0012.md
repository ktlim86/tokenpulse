---
story_id: story_0012
prd_ref: prd_0001
title: TokenPulse CLI commands
status: completed
story_points: 5
depends_on:
  - story_0002
  - story_0005
  - story_0006
  - story_0007
sprint: 2
---

# TokenPulse CLI commands

## User or business value

As the owner, I need `ingest`, `status`, `serve`, `mcp`, and `hook` commands, so that agents and humans can run TokenPulse without editing code.

## Acceptance criteria

### Happy cases

- [x] `tokenpulse status` prints current totals from the database.
- [x] `tokenpulse ingest --adapter grok-build` reads stdin JSON and prints accepted/deduped/rejected counts.

### Unhappy cases

- [x] An unknown adapter exits 2.
- [x] `tokenpulse hook` exits 0 after a parse failure so the coding agent is not blocked.

### Safeguarding fail points

- [x] CLI help and errors never print secret environment values.

## Outputs and owned paths

- outputs: CLI entrypoints
- owned_paths:
  - `src/cli/main.ts`
  - `tests/cli/main.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/cli/main.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T05:46:58Z
- completed_at: 2026-12-26T05:49:12Z
- actual_duration: PT2M14S
- actual_vs_estimated: 5 story points; measured PT2M14S
