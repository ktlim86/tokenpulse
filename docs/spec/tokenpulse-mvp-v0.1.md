# TokenPulse MVP v0.1 specification

TokenPulse is a local metrics tool that shows how many tokens coding agents spend. It records input tokens, output tokens, thinking or reasoning tokens, parallel subagent runs, Model Context Protocol tool calls, and `SKILL.md` skill loads. Version 0.1 reads only official hooks, OpenTelemetry exports, local transcripts, or documented interfaces from Grok Build and Claude Code. It stores counts in SQLite, with optional Turso Cloud, and shows the numbers on a status line and a dashboard bound to `127.0.0.1`. It never stores prompts, code, or login secrets. The owner uses those numbers to cut token spend.

- Name: TokenPulse
- Repository: `https://github.com/ktlim86/tokenpulse`
- Task ID: `8af4a327e2ec`
- Status: locked
- Version: v0.1
- Date: 2026-12-26

## Locked MVP v0.1 scope

- Coding-agent adapters: Grok Build (command-line interface, Desktop, and Cloud virtual machines via Turso) and Claude Code.
- Pluggable `AgentAdapter` interface so OpenAI Codex CLI, Google Antigravity, and Kimi Code CLI can drop in during v0.2.
- Deduplication when Grok Build auto-loads Claude Code hooks through `[compat.claude]`.
- Display: native command-line status line (Grok Build `status-line` and Claude Code `statusLine`) plus a local web dashboard.
- Dashboard features: live Server-Sent Events, live parallel subagent count, ticking durations, concurrency time-series chart, and per-agent / thinking / MCP / skill token breakdowns.
- Storage: SQLite-first through `@libsql/client`, plain SQL queryable, with drop-in Turso Cloud support.
- Thin MCP server so Grok Bot can query live and historical metrics and log outer Cloud Agent runs.
- Raw numbers only in `tokenpulse.config.json`. No alert thresholds.

## Out of scope

- Terminal live-watch (TUI). Deferred to v0.2.
- Configurable alert thresholds. Deferred to v0.2.
- Adapters for OpenAI Codex CLI, Google Antigravity, and Kimi Code CLI. Deferred to v0.2.
- Reading, storing, or reusing OAuth tokens, session cookies, or login credentials.
- Patching or modifying any coding-agent binary or runtime.
- Proxying model calls through a subscription command-line interface.
- Storing raw prompts, code bodies, tool argument bodies, or secrets.
- Binding the dashboard to any address other than `127.0.0.1`.
- Multi-user authentication on the local dashboard.

## Data model

All timestamps are UTC ISO-8601 text. All token counts are integers `>= 0` or SQL `NULL` when the provider did not supply a value and no estimate was computed. Writers are TokenPulse ingest processes only. Readers are the status line, dashboard, CLI, and MCP server.

### Table `sessions`

| Column           | Type             | Rule                                   |
| ---------------- | ---------------- | -------------------------------------- |
| `session_id`     | TEXT PRIMARY KEY | Provider session id. Required.         |
| `adapter_id`     | TEXT NOT NULL    | `grok-build` or `claude-code` in v0.1. |
| `host_kind`      | TEXT NOT NULL    | `cli`, `desktop`, or `cloud-vm`.       |
| `workspace_root` | TEXT             | Path only. Never file contents.        |
| `started_at`     | TEXT NOT NULL    | First observed event time.             |
| `ended_at`       | TEXT             | Set on session end.                    |
| `model_id`       | TEXT             | Last observed model id.                |

Invariant: one row per `(adapter_id, session_id)`. A second start with the same key updates `model_id` and leaves `started_at` unchanged.

### Table `agent_runs`

| Column          | Type             | Rule                                                                                                       |
| --------------- | ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `run_id`        | TEXT PRIMARY KEY | Stable id. For a parent session this equals `session_id`. For a subagent this is the provider subagent id. |
| `session_id`    | TEXT NOT NULL    | Foreign key to `sessions.session_id`.                                                                      |
| `parent_run_id` | TEXT             | `NULL` for the parent agent.                                                                               |
| `adapter_id`    | TEXT NOT NULL    | Same values as `sessions.adapter_id`.                                                                      |
| `agent_role`    | TEXT NOT NULL    | `parent` or `subagent`.                                                                                    |
| `agent_type`    | TEXT             | Provider type such as `explore`. No prompt text.                                                           |
| `status`        | TEXT NOT NULL    | `running`, `completed`, `failed`, or `orphaned`.                                                           |
| `started_at`    | TEXT NOT NULL    | Start time.                                                                                                |
| `ended_at`      | TEXT             | End time.                                                                                                  |
| `duration_ms`   | INTEGER          | `NULL` while `running`. Computed as end minus start when ended.                                            |

Invariant: at most one `running` row per `run_id`. A live duration is computed at read time as `now - started_at` and is not written on every tick.

### Table `token_usage`

| Column                  | Type             | Rule                                                       |
| ----------------------- | ---------------- | ---------------------------------------------------------- |
| `usage_id`              | TEXT PRIMARY KEY | Idempotency key.                                           |
| `session_id`            | TEXT NOT NULL    | Foreign key.                                               |
| `run_id`                | TEXT NOT NULL    | Foreign key to `agent_runs.run_id`.                        |
| `adapter_id`            | TEXT NOT NULL    | Adapter that produced the row.                             |
| `source_channel`        | TEXT NOT NULL    | `hook`, `otel`, `transcript`, or `mcp-log`.                |
| `observed_at`           | TEXT NOT NULL    | Event time.                                                |
| `model_id`              | TEXT             | Provider model id.                                         |
| `input_tokens`          | INTEGER          | Exact provider input tokens when present.                  |
| `output_tokens`         | INTEGER          | Exact provider output tokens when present.                 |
| `reasoning_tokens`      | INTEGER          | Exact provider reasoning or thinking tokens when present.  |
| `cache_read_tokens`     | INTEGER          | Exact cache-read tokens when present.                      |
| `cache_creation_tokens` | INTEGER          | Exact cache-creation tokens when present.                  |
| `reasoning_source`      | TEXT NOT NULL    | `exact` or `estimated`.                                    |
| `est_input_tokens`      | INTEGER          | Local estimate. `NULL` when unused.                        |
| `est_output_tokens`     | INTEGER          | Local estimate. `NULL` when unused.                        |
| `est_skill_tokens`      | INTEGER          | Local estimate of a loaded `SKILL.md`. `NULL` when unused. |
| `skill_name`            | TEXT             | Skill name only. Never skill body.                         |
| `request_id`            | TEXT             | Provider request or event id when present.                 |

Rules for exact versus estimated fields:

- If the provider reports a field, store it in the exact column and leave the matching `est_*` column `NULL`.
- Grok Build OpenTelemetry documents `reasoning_tokens` on `grok_code.api_request` and `type=reasoning` on `grok_code.token.usage`. When those fields are present, `reasoning_source` is `exact`.
- Claude Code OpenTelemetry documents `input_tokens`, `output_tokens`, `cache_read_tokens`, and `cache_creation_tokens`. It does not document a separate thinking-token field. When no provider thinking count is present, `reasoning_tokens` stays `NULL`.
- `reasoning_source` is `exact` only when a provider reasoning or thinking count was stored in `reasoning_tokens`. Otherwise `reasoning_source` is `estimated` and `reasoning_tokens` stays `NULL` until a measured estimator exists.
- Local estimates use a documented tokenizer only after `build` measures it. Until then, every `est_*` field stays `NULL`. Do not invent a tokens-per-character ratio.
- Token counts from OpenTelemetry win over hook or transcript counts for the same `request_id`. A later hook or transcript event with that `request_id` is stored only when no OpenTelemetry row exists yet. This stops double counting.

### Table `mcp_calls`

| Column                   | Type             | Rule                                                                                 |
| ------------------------ | ---------------- | ------------------------------------------------------------------------------------ |
| `call_id`                | TEXT PRIMARY KEY | Idempotency key.                                                                     |
| `session_id`             | TEXT NOT NULL    | Foreign key.                                                                         |
| `run_id`                 | TEXT NOT NULL    | Foreign key.                                                                         |
| `adapter_id`             | TEXT NOT NULL    | Adapter.                                                                             |
| `observed_at`            | TEXT NOT NULL    | Event time.                                                                          |
| `mcp_server_name`        | TEXT             | Server name when the provider supplies it.                                           |
| `mcp_tool_name`          | TEXT             | Tool name when the provider supplies it.                                             |
| `tokens_in`              | INTEGER          | Tokens of the tool input payload when countable without storing the payload.         |
| `tokens_out`             | INTEGER          | Tokens of the tool output payload when countable without storing the payload.        |
| `schema_overhead_tokens` | INTEGER          | Tokens of the tool schema when the schema is available from a documented tools list. |
| `tokens_source`          | TEXT NOT NULL    | `exact` or `estimated`.                                                              |
| `duration_ms`            | INTEGER          | Provider duration when present.                                                      |
| `outcome`                | TEXT             | `success`, `failure`, or `unknown`.                                                  |

Invariant: TokenPulse counts tokens and then discards payload text. Payload text is never written.

### Table `skill_usages`

| Column             | Type             | Rule                                                                                              |
| ------------------ | ---------------- | ------------------------------------------------------------------------------------------------- |
| `skill_usage_id`   | TEXT PRIMARY KEY | Idempotency key.                                                                                  |
| `session_id`       | TEXT NOT NULL    | Foreign key.                                                                                      |
| `run_id`           | TEXT NOT NULL    | Foreign key.                                                                                      |
| `adapter_id`       | TEXT NOT NULL    | Adapter.                                                                                          |
| `observed_at`      | TEXT NOT NULL    | Event time.                                                                                       |
| `skill_name`       | TEXT NOT NULL    | Skill name only.                                                                                  |
| `trigger`          | TEXT             | `slash_command`, `skill_md_read`, `skill_tool`, or `unknown`.                                     |
| `est_skill_tokens` | INTEGER          | Local estimate of the skill file size in tokens when the file can be read as metrics-only length. |
| `skill_source`     | TEXT             | Provider source label when present.                                                               |

Invariant: `SKILL.md` body text is never stored.

### Indexes

```sql
CREATE INDEX idx_sessions_adapter_started ON sessions (adapter_id, started_at);
CREATE INDEX idx_agent_runs_session_status ON agent_runs (session_id, status);
CREATE INDEX idx_agent_runs_parent ON agent_runs (parent_run_id);
CREATE INDEX idx_token_usage_session_time ON token_usage (session_id, observed_at);
CREATE INDEX idx_token_usage_run ON token_usage (run_id);
CREATE INDEX idx_mcp_calls_session_time ON mcp_calls (session_id, observed_at);
CREATE INDEX idx_skill_usages_session_time ON skill_usages (session_id, observed_at);
CREATE UNIQUE INDEX idx_token_usage_request ON token_usage (adapter_id, request_id) WHERE request_id IS NOT NULL;
```

### Idempotency keys

- `token_usage.usage_id` = SHA-256 of `adapter_id|session_id|run_id|source_channel|request_id|observed_at|model_id`. If `request_id` is present, `observed_at` is omitted from the hash so a retry with a new clock still collides.
- `mcp_calls.call_id` = SHA-256 of `adapter_id|session_id|run_id|tool_use_id|mcp_tool_name|observed_at`. Prefer provider `tool_use_id` when present.
- `skill_usages.skill_usage_id` = SHA-256 of `adapter_id|session_id|run_id|skill_name|trigger|observed_at`.
- Inserts use `INSERT ... ON CONFLICT DO NOTHING`. A retry must not increment totals.

### Dedup across Grok Build and Claude Code hooks

When Grok Build `[compat.claude] hooks = true` (documented default), the same Claude hook command can fire from Grok Build and from Claude Code.

Rule:

1. Compute a `hook_fingerprint` = SHA-256 of `session correlation|normalized event name|tool_use_id or empty|cwd`.
2. Session correlation uses the Grok `sessionId` when the payload is a Grok hook, and the Claude `session_id` when the payload is a Claude hook. These ids are not assumed equal.
3. If two events share `tool_use_id` and normalized event name and arrive within the configured `dedup_window_ms`, keep the first write and drop the second.
4. If `tool_use_id` is absent, drop the second event only when adapter ids differ, event names match, `cwd` matches, normalized tool name matches, and arrival times fall inside `dedup_window_ms`. If the tool name is also absent, do not drop the event.
5. Status-line reads sum stored rows after dedup. They never add hook stdout counts on top of database totals.

## Configuration contract

File: `tokenpulse.config.json` in the workspace root, overridden by `~/.tokenpulse/config.json` if the workspace file is absent.

Environment variable precedence, highest first:

1. Process environment variables
2. `~/.tokenpulse/.env` only for `TOKENPULSE_DB_URL` and `TOKENPULSE_DB_AUTH_TOKEN`, and only if the file mode is `0600`
3. Config file
4. Built-in defaults

Default `tokenpulse.config.json`:

```json
{
  "storage": {
    "sqlite_path": "~/.tokenpulse/tokenpulse.db",
    "turso_enabled": false
  },
  "dashboard": {
    "host": "127.0.0.1",
    "port": 8787
  },
  "privacy": {
    "store_raw_prompts": false
  },
  "ingest": {
    "dedup_window_ms": 2000,
    "orphan_after_ms": 300000,
    "jsonl_max_line_bytes": 1048576
  },
  "adapters": {
    "grok-build": { "enabled": true },
    "claude-code": { "enabled": true }
  }
}
```

`dedup_window_ms`, `orphan_after_ms`, and `jsonl_max_line_bytes` are configuration defaults chosen for v0.1 implementation. They are not measured performance results.

Validation:

- `dashboard.host` must equal `127.0.0.1`. Any other value is a startup error.
- `privacy.store_raw_prompts` must equal `false` in v0.1. `true` is a startup error.
- `storage.turso_enabled: true` requires `TOKENPULSE_DB_URL`. `TOKENPULSE_DB_AUTH_TOKEN` is required when the URL is a remote Turso URL.
- Unknown keys fail validation.

## CLI contract

Binary name after build: `tokenpulse`. Until `build` lands, only `src/version.ts` exists.

| Command                            | Input                                                   | Output                                                         | Errors                                                                                       | Idempotency                                               |
| ---------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `tokenpulse ingest --adapter <id>` | Hook JSON on stdin, or `--otel-file`, or `--transcript` | One JSON line `{ "accepted": n, "deduped": n, "rejected": n }` | Exit 2 on invalid adapter or config                                                          | Replaying the same payload does not change totals         |
| `tokenpulse status`                | Optional `--session`                                    | One line of current totals                                     | Exit 2 if database cannot open                                                               | Read-only                                                 |
| `tokenpulse serve`                 | Config                                                  | Dashboard on `127.0.0.1`                                       | Exit 2 if host is not `127.0.0.1`                                                            | Starting twice on the same port fails with address-in-use |
| `tokenpulse mcp`                   | Config                                                  | MCP stdio server                                               | Exit 2 if database cannot open                                                               | Tool retries follow each tool's idempotency rule          |
| `tokenpulse hook --adapter <id>`   | Provider hook JSON on stdin                             | Empty stdout, exit 0                                           | Exit 0 on parse failure after logging a metrics-only error, so a hook never blocks the agent | Same as ingest                                            |

`tokenpulse hook` must exit 0 even when ingest fails, because Grok Build and Claude Code treat hook failures as fail-open or as user-visible errors. TokenPulse records the failure in its own log without prompt text.

## AgentAdapter contract

```ts
export type AdapterId = "grok-build" | "claude-code";

export interface AgentAdapter {
  readonly id: AdapterId;
  detect(input: AdapterDetectInput): boolean;
  parseHook(payload: unknown): NormalizedEvent[];
  parseOtel(payload: unknown): NormalizedEvent[];
  parseTranscriptLine(line: string): NormalizedEvent[];
}
```

`NormalizedEvent` fields: `kind` (`session_start`, `session_end`, `subagent_start`, `subagent_stop`, `token_usage`, `mcp_call`, `skill_usage`), `adapter_id`, `session_id`, `run_id`, `observed_at`, metrics fields listed in the schema, and `idempotency_parts`.

Errors: unknown payload shape returns an empty list plus a rejected count. Adapters never throw on a single bad event.

v0.2 adapters implement the same interface with new `id` values. v0.1 code must not switch on adapter ids outside the adapter registry.

## HTTP and SSE dashboard API

Base URL: `http://127.0.0.1:<port>`.

| Method | Path            | Output                                                 | Errors                                                          |
| ------ | --------------- | ------------------------------------------------------ | --------------------------------------------------------------- |
| `GET`  | `/`             | Dashboard HTML                                         | 500 if snapshot query fails                                     |
| `GET`  | `/api/snapshot` | JSON snapshot defined below                            | 500 with `{ "error": "snapshot_failed" }`                       |
| `GET`  | `/api/events`   | `text/event-stream` of snapshot events named `metrics` | Closes the stream on query failure after sending `event: error` |

Snapshot JSON:

```json
{
  "generated_at": "2026-12-26T00:00:00Z",
  "remote_status": "ok",
  "live_subagent_count": 0,
  "running_runs": [],
  "concurrency_series": [],
  "tokens": {
    "input": 0,
    "output": 0,
    "reasoning_exact": 0,
    "reasoning_estimated": 0,
    "mcp_in": 0,
    "mcp_out": 0,
    "mcp_schema": 0,
    "skill_estimated": 0
  },
  "by_adapter": []
}
```

`running_runs` items: `run_id`, `adapter_id`, `agent_type`, `started_at`, `live_duration_ms`.

`concurrency_series` items: `bucket_start`, `running_count`. Bucket width is 5 seconds. That width is a display default, not a measured latency target.

Idempotency: all dashboard routes are read-only.

The server rejects any bind host other than `127.0.0.1`.

## Grok Bot MCP server tools

Transport: stdio. No network listener.

### `tokenpulse_live_snapshot`

- Input: `{}` or `{ "session_id": string }`
- Output: the same snapshot object as `GET /api/snapshot`
- Errors: `{ "error": "snapshot_failed" }`
- Idempotency: read-only

### `tokenpulse_query_usage`

- Input: `{ "from": string, "to": string, "adapter_id"?: string, "group_by": "adapter" | "session" | "skill" | "mcp_tool" }`
- Output: `{ "rows": [ { "key": string, "input_tokens": number, "output_tokens": number, "reasoning_tokens": number, "mcp_tokens_in": number, "mcp_tokens_out": number, "skill_tokens": number } ] }`
- Errors: `{ "error": "invalid_range" }` when `from` or `to` is not ISO-8601 or `from` > `to`
- Idempotency: read-only

### `tokenpulse_log_cloud_run`

- Input: `{ "session_id": string, "run_id": string, "host_kind": "cloud-vm", "started_at": string, "ended_at"?: string, "status": "running" | "completed" | "failed", "input_tokens"?: number, "output_tokens"?: number, "reasoning_tokens"?: number }`
- Output: `{ "accepted": true, "run_id": string }`
- Errors: `{ "error": "invalid_cloud_run" }`
- Idempotency: the same `run_id` upserts status and token fields. A retry with the same payload leaves one row.

This tool records outer Cloud Agent runs that Grok Bot already knows. It does not read Cloud Agent credentials.

## Failure modes

| Failure                                | Required behaviour                                                                                                                                                                                                                                        |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duplicate hooks from `[compat.claude]` | Apply the dedup rule. Totals stay unchanged on the second event.                                                                                                                                                                                          |
| Crashed or orphaned subagent           | If `status = running` and `now - started_at > orphan_after_ms` and no stop event arrived, set `status = orphaned` and `ended_at` to the detection time. Live count excludes `orphaned`.                                                                   |
| SQLite write-ahead logging contention  | Open with `PRAGMA journal_mode=WAL` and `busy_timeout=5000`. Retry a busy write up to 5 times. After that, return a visible ingest error and do not drop the event silently. The `5000` and `5` values are implementation defaults, not measured latency. |
| Turso offline or timeout               | Keep writing to local SQLite. Mark `storage.remote_status = "degraded"` in snapshot JSON. Retry remote sync on the next successful request. Do not block the status line on Turso.                                                                        |
| Malformed JSONL                        | Skip the line, increment `rejected`, continue. A line longer than `jsonl_max_line_bytes` is rejected without being parsed.                                                                                                                                |
| Missing transcript file                | Return rejected count 1 for that source and keep serving stored metrics.                                                                                                                                                                                  |
| Dashboard port in use                  | `tokenpulse serve` exits 2 with `address_in_use`.                                                                                                                                                                                                         |
| Config tries to bind `0.0.0.0`         | Startup fails.                                                                                                                                                                                                                                            |
| Hook process crash                     | Provider continues. TokenPulse does not retry by reading credentials.                                                                                                                                                                                     |

## Security and Terms of Use boundaries

1. Never read, store, or reuse OAuth tokens, session cookies, or login credentials from any coding agent.
2. Never patch or modify any coding agent binary or runtime, and never proxy model calls through a subscription command-line interface.
3. Only consume official hooks, OpenTelemetry exports, local transcript logs, or documented APIs.
4. Metrics-only by default (`privacy.store_raw_prompts: false`): never store raw prompts, code bodies, or secrets in SQLite or Turso; bind local dashboard to `127.0.0.1` only; read Turso credentials from env vars first with `~/.tokenpulse/.env` (`chmod 600`) fallback.

Additional rules:

- Transcript readers may parse documented usage objects and event names. They must discard message text after extracting metrics.
- Logs may contain session ids, adapter ids, and error codes. Logs must not contain prompt text, tool arguments, or tokens.
- The MCP server trusts the local stdio caller. It still refuses any tool argument that asks it to return stored prompt text, because that text is never stored.
- `.env` files are gitignored. Committed files record environment variable names only.

## Measurable targets

No TokenPulse runtime artifact exists yet beyond the init sanity module. Every product target below is therefore unmeasured.

| Target                     | Value                                                     | Check command                                                                                 |
| -------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Status-line render latency | unknown until measured on real artifact                   | `npm run bench:status-line` after `build` adds that script                                    |
| Dashboard snapshot latency | unknown until measured on real artifact                   | `npm run bench:snapshot` after `build` adds that script                                       |
| Ingest throughput          | unknown until measured on real artifact                   | `npm run bench:ingest` after `build` adds that script                                         |
| Dedup correctness          | 100% of fixture duplicate pairs collapse to one row       | `npm run test:integration -- tests/integration/hook_dedup.test.ts` after that file exists     |
| Dashboard bind address     | `127.0.0.1` only                                          | `npm run test:integration -- tests/integration/dashboard_bind.test.ts` after that file exists |
| Privacy default            | `store_raw_prompts` false and no prompt columns in schema | `npm run test:unit -- tests/privacy/redact.test.ts` after that file exists                    |
| Init unit sanity           | current `getVersion` test passes                          | `npm run test:unit`                                                                           |

## Official sources used

Checked on 2026-12-26:

- Grok Build status line: `https://docs.grok.com/build/features/status-line`
- Grok Build hooks: `https://docs.grok.com/build/features/hooks`
- Grok Build `[compat.claude]`: `https://docs.grok.com/build/settings/reference`
- Grok Build OpenTelemetry: `https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/24-monitoring-usage.md`
- Claude Code status line: `https://code.claude.com/docs/en/statusline`
- Claude Code hooks: `https://code.claude.com/docs/en/hooks`
- Claude Code OpenTelemetry: `https://code.claude.com/docs/en/monitoring-usage`

If a later provider version renames a field, `build` must re-read the live docs and update the adapter. The adapter must not guess field names.

## Legend

- **API:** application programming interface, the contract a program uses to talk to another program.
- **CLI:** command-line interface, a command a human or an agent can run with explicit arguments.
- **JSON:** JavaScript Object Notation, a machine-readable text format.
- **JSONL:** JSON Lines, one JSON object per line.
- **MCP:** Model Context Protocol, a standard way for an agent to call external tools.
- **MVP:** minimal viable product, the smallest slice that proves the goal.
- **OTel:** OpenTelemetry, a standard for exporting metrics and events.
- **SQL:** Structured Query Language, the query language used by SQLite and Turso.
- **SSE:** Server-Sent Events, a one-way live stream from the local dashboard server to the browser.
- **TUI:** terminal user interface, a live text dashboard in the terminal.
- **WAL:** write-ahead logging, a SQLite journal mode that lets readers continue during writes.
