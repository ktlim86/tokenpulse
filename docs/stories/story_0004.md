---
story_id: story_0004
prd_ref: prd_0001
title: Metrics-only privacy redaction
status: completed
story_points: 3
depends_on: []
sprint: 0
---

# Metrics-only privacy redaction

## User or business value

As the owner, I need ingest to drop prompt and secret text, so that the metrics store stays safe to query.

## Acceptance criteria

### Happy cases

- [x] A payload with usage numbers keeps the numbers and drops message text.
- [x] Skill handling keeps `skill_name` and drops `SKILL.md` body text.

### Unhappy cases

- [x] A payload that contains only prompt text produces no stored text fields.
- [x] Keys named like tokens, cookies, or authorization headers are dropped.

### Safeguarding fail points

- [x] Redaction runs before any database write.
- [x] Logs from redaction contain field names only, never values.

## Outputs and owned paths

- outputs: privacy redaction helper
- owned_paths:
  - `src/privacy/redact.ts`
  - `tests/privacy/redact.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/privacy/redact.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T05:09:39Z
- completed_at: 2026-12-26T05:10:31Z
- actual_duration: PT52S
- actual_vs_estimated: 3 story points; measured PT52S
