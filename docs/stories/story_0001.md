---
story_id: story_0001
prd_ref: prd_0001
title: SQLite and Turso schema client
status: draft
story_points: 5
depends_on: []
wave: 0
---

# SQLite and Turso schema client

## User or business value

As the owner, I need a queryable metrics store, so that every later surface reads the same token and run rows.

## Acceptance criteria

### Happy cases

- [ ] Opening a local SQLite path creates `sessions`, `agent_runs`, `token_usage`, `mcp_calls`, and `skill_usages` with the locked columns and indexes.
- [ ] When `TOKENPULSE_DB_URL` is set and Turso is enabled, the same schema applies through `@libsql/client`.

### Unhappy cases

- [ ] A missing parent `session_id` rejects an `agent_runs` insert.
- [ ] Turso enabled without `TOKENPULSE_DB_URL` fails startup with a named config error.

### Safeguarding fail points

- [ ] Schema contains no prompt, code, cookie, or credential columns.
- [ ] A failed migration leaves the previous schema intact.

## Outputs and owned paths

- outputs: SQLite/Turso schema and client
- owned_paths:
  - `src/storage/schema.ts`
  - `src/storage/schema.test.ts`
  - `src/storage/client.ts`
  - `src/storage/client.test.ts`
  - `migrations/0001_init.sql`

## Verify command

`verify_cmd`: `npm run test:unit -- src/storage/schema.test.ts src/storage/client.test.ts`

## Completion duration tracking

- started_at:
- completed_at:
- actual_duration:
- actual_vs_estimated:
