---
story_id: story_0008
prd_ref: prd_0001
title: Exact and estimated token fields
status: completed
story_points: 3
depends_on:
  - story_0004
sprint: 1
---

# Exact and estimated token fields

## User or business value

As the owner, I need exact provider counts kept separate from estimates, so that I do not treat a guess as a bill.

## Acceptance criteria

### Happy cases

- [x] When an exact field is present, the matching `est_*` field stays `NULL`.
- [x] `reasoning_source` is `exact` only when a provider reasoning or thinking count is present.

### Unhappy cases

- [x] With no tokenizer measurement, estimates stay `NULL`.
- [x] A negative token count is rejected.

### Safeguarding fail points

- [x] Estimation never reads stored prompt text, because prompt text is never stored.

## Outputs and owned paths

- outputs: token field normalizer
- owned_paths:
  - `src/tokens/normalize.ts`
  - `tests/tokens/normalize.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/tokens/normalize.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T05:17:52Z
- completed_at: 2026-12-26T05:18:03Z
- actual_duration: PT11S
- actual_vs_estimated: 3 story points; measured PT11S
