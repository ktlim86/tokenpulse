---
story_id: story_0003
prd_ref: prd_0001
title: AgentAdapter interface and registry
status: draft
story_points: 2
depends_on: []
wave: 0
---

# AgentAdapter interface and registry

## User or business value

As a later adapter author, I need one parse contract, so that Codex, Antigravity, and Kimi can drop in without rewriting ingest.

## Acceptance criteria

### Happy cases

- [ ] The registry returns an adapter by `grok-build` or `claude-code`.
- [ ] `NormalizedEvent` carries only metrics fields named in the locked spec.

### Unhappy cases

- [ ] An unknown adapter id returns a named error.
- [ ] A parser that receives a non-object payload returns an empty event list.

### Safeguarding fail points

- [ ] The interface has no method that returns prompt text or credentials.

## Outputs and owned paths

- outputs: `AgentAdapter` types and registry
- owned_paths:
  - `src/adapters/types.ts`
  - `src/adapters/types.test.ts`
  - `src/adapters/registry.ts`
  - `src/adapters/registry.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/adapters/types.test.ts src/adapters/registry.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
