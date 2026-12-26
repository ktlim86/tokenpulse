---
story_id: story_0004
prd_ref: prd_0001
title: Metrics-only privacy redaction
status: draft
story_points: 3
depends_on: []
wave: 0
---

# Metrics-only privacy redaction

## User or business value

As the owner, I need ingest to drop prompt and secret text, so that the metrics store stays safe to query.

## Acceptance criteria

### Happy cases

- [ ] A payload with usage numbers keeps the numbers and drops message text.
- [ ] Skill handling keeps `skill_name` and drops `SKILL.md` body text.

### Unhappy cases

- [ ] A payload that contains only prompt text produces no stored text fields.
- [ ] Keys named like tokens, cookies, or authorization headers are dropped.

### Safeguarding fail points

- [ ] Redaction runs before any database write.
- [ ] Logs from redaction contain field names only, never values.

## Outputs and owned paths

- outputs: privacy redaction helper
- owned_paths:
  - `src/privacy/redact.ts`
  - `src/privacy/redact.test.ts`

## Verify command

`verify_cmd`: `npm run test:unit -- src/privacy/redact.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
