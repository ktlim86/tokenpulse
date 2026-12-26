---
story_id: story_0001
prd_ref: prd_0001
title: SQLite and Turso schema client
status: completed
story_points: 5
depends_on: []
sprint: 0
---

# SQLite and Turso schema client

## User or business value

As the owner, I need a queryable metrics store, so that every later surface reads the same token and run rows.

## Acceptance criteria

### Happy cases

- [x] Opening a local SQLite path creates `sessions`, `agent_runs`, `token_usage`, `mcp_calls`, and `skill_usages` with the locked columns and indexes.
- [x] When `TOKENPULSE_DB_URL` is set and Turso is enabled, the same schema applies through `@libsql/client`.

### Unhappy cases

- [x] A missing parent `session_id` rejects an `agent_runs` insert.
- [x] Turso enabled without `TOKENPULSE_DB_URL` fails startup with a named config error.

### Safeguarding fail points

- [x] Schema contains no prompt, code, cookie, or credential columns.
- [x] A failed migration leaves the previous schema intact.

## Outputs and owned paths

- outputs: SQLite/Turso schema and client
- owned_paths:
  - `src/storage/schema.ts`
  - `tests/storage/schema.test.ts`
  - `src/storage/client.ts`
  - `tests/storage/client.test.ts`
  - `migrations/0001_init.sql`

## Verify command

`verify_cmd`: `npm run test:unit -- tests/storage/schema.test.ts tests/storage/client.test.ts`

## Completion duration tracking

- started_at: 2026-12-26T05:07:12Z
- completed_at: 2026-12-26T05:08:09Z
- actual_duration: PT57S
- actual_vs_estimated: 5 story points; measured PT57S
