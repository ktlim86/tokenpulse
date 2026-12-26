---
story_id: story_0002
prd_ref: prd_0001
title: Load TokenPulse configuration
status: draft
story_points: 3
depends_on: []
wave: 0
---

# Load TokenPulse configuration

## User or business value

As the owner, I need one validated config file, so that storage, dashboard bind, and privacy defaults stay locked.

## Acceptance criteria

### Happy cases

- [ ] Missing config file loads the locked defaults, including `dashboard.host = 127.0.0.1` and `privacy.store_raw_prompts = false`.
- [ ] Environment variables override file values for `TOKENPULSE_DB_URL` and `TOKENPULSE_DB_AUTH_TOKEN`.

### Unhappy cases

- [ ] `dashboard.host` other than `127.0.0.1` fails validation.
- [ ] `privacy.store_raw_prompts: true` fails validation in v0.1.

### Safeguarding fail points

- [ ] `~/.tokenpulse/.env` is ignored unless its mode is `0600`.
- [ ] Config load never prints secret values.

## Outputs and owned paths

- outputs: validated runtime config
- owned_paths:
  - `src/config/load.ts`
  - `src/config/load.test.ts`
  - `tokenpulse.config.json`

## Verify command

`verify_cmd`: `npm run test:unit -- src/config/load.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
