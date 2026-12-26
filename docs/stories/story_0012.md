---
story_id: story_0012
prd_ref: prd_0001
title: TokenPulse CLI commands
status: draft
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

- [ ] `tokenpulse status` prints current totals from the database.
- [ ] `tokenpulse ingest --adapter grok-build` reads stdin JSON and prints accepted/deduped/rejected counts.

### Unhappy cases

- [ ] An unknown adapter exits 2.
- [ ] `tokenpulse hook` exits 0 after a parse failure so the coding agent is not blocked.

### Safeguarding fail points

- [ ] CLI help and errors never print secret environment values.

## Outputs and owned paths

- outputs: CLI entrypoints
- owned_paths:
  - `src/cli/main.ts`
  - `src/cli/main.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/cli/main.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
