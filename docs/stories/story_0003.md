---
story_id: story_0003
prd_ref: prd_0001
title: AgentAdapter interface and registry
status: completed
story_points: 2
depends_on: []
sprint: 0
---

# AgentAdapter interface and registry

## User or business value

As a later adapter author, I need one parse contract, so that Codex, Antigravity, and Kimi can drop in without rewriting ingest.

## Acceptance criteria

### Happy cases

- [x] The registry returns an adapter by `grok-build` or `claude-code`.
- [x] `NormalizedEvent` carries only metrics fields named in the locked spec.

### Unhappy cases

- [x] An unknown adapter id returns a named error.
- [x] A parser that receives a non-object payload returns an empty event list.

### Safeguarding fail points

- [x] The interface has no method that returns prompt text or credentials.

## Outputs and owned paths

- outputs: `AgentAdapter` types and registry
- owned_paths:
  - `src/adapters/types.ts`
  - `tests/adapters/types.test.ts`
  - `src/adapters/registry.ts`
  - `tests/adapters/registry.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/adapters/types.test.ts tests/adapters/registry.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T05:09:01Z
- completed_at: 2026-12-26T05:09:39Z
- actual_duration: PT38S
- actual_vs_estimated: 2 story points; measured PT38S
