# TokenPulse

TokenPulse tracks token usage, thinking/reasoning tokens, parallel subagent runs (live count, concurrency time series, live duration + history), Model Context Protocol (MCP) tool calls (tokens IN/OUT + schema overhead where available), and `SKILL.md` usage so the owner can optimize and reduce token spend across coding agents.

## Goal

Give the owner one metrics-only view of coding-agent spend. The first adapters are Grok Build (command-line interface, Desktop, and Cloud virtual machines via Turso) and Claude Code. Later adapters plug into the same `AgentAdapter` interface.

## MVP v0.1 scope

- Ingest official hooks, OpenTelemetry exports, local transcript logs, or documented application programming interfaces.
- Store metrics in SQLite first, with drop-in Turso Cloud support.
- Show a native command-line status line for Grok Build and Claude Code.
- Serve a local web dashboard on `127.0.0.1` with live Server-Sent Events, live parallel subagent count and ticking durations, a concurrency time-series chart, and per-agent / thinking / MCP / skill token breakdowns.
- Expose a thin MCP server so Grok Bot can query live and historical metrics and log outer Cloud Agent runs.
- Deduplicate events when Grok Build auto-loads Claude Code hooks through `[compat.claude]`.

## Out of scope for v0.1

- Terminal live-watch (TUI)
- Configurable alert thresholds
- OpenAI Codex CLI, Google Antigravity, and Kimi Code CLI adapters (planned for v0.2)
- Storing raw prompts, code bodies, or secrets

## Compliance guardrails

1. Never read, store, or reuse OAuth tokens, session cookies, or login credentials from any coding agent.
2. Never patch or modify any coding agent binary/runtime, and never proxy model calls through a subscription CLI.
3. Only consume official hooks, OpenTelemetry exports, local transcript logs, or documented APIs.
4. Metrics-only by default (`privacy.store_raw_prompts: false`): never store raw prompts, code bodies, or secrets in SQLite or Turso; bind local dashboard to `127.0.0.1` only; read Turso credentials from env vars first with `~/.tokenpulse/.env` (`chmod 600`) fallback.

## Stack

- TypeScript on Node.js 22+
- `@libsql/client` for SQLite and Turso
- `@modelcontextprotocol/sdk` for the Grok Bot MCP server
- `zod` for config and payload validation
- Vitest for unit and integration tests
- Playwright for later dashboard user-interface tests

## How to use TokenPulse

The commands below match the CLI in `src/cli/main.ts`. After `npm run build`, `package.json` exposes the `tokenpulse` bin at `dist/cli/main.js`. You can also run the TypeScript entrypoint with `npx tsx src/cli/main.ts`.

### 1. Prerequisites and quick start

- Node.js 22 or newer (`package.json` `engines.node` is `>=22`)
- npm

```bash
git clone https://github.com/ktlim86/tokenpulse.git
cd tokenpulse
npm install
npm run build
```

`npm run build` writes `dist/cli/main.js`. `package.json` registers that file as the `tokenpulse` bin. In this checkout, run either form:

```bash
npx tsx src/cli/main.ts --help
node dist/cli/main.js --help
```

When the package is installed, the bin is available as `npx tokenpulse --help`.

Help prints:

```text
tokenpulse ingest --adapter <id>
tokenpulse status [--session <id>]
tokenpulse status-line
tokenpulse statusLine
tokenpulse serve
tokenpulse mcp
tokenpulse hook --adapter <id>
```

Pipe JSON for `ingest`, `hook`, and `status-line`. `serve`, `mcp`, `status`, and `--help` do not wait for stdin to end.

```bash
npx tsx src/cli/main.ts serve
```

Then open `http://127.0.0.1:8787/api/snapshot`. Stop the server with Ctrl+C.

### 2. Configuration

TokenPulse loads `tokenpulse.config.json` from the current working directory. If that file is missing, it loads `~/.tokenpulse/config.json`. If both are missing, it uses the built-in defaults below. Unknown keys fail validation.

Default file (also committed as `tokenpulse.config.json`):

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

| Field                          | Rule                                                             |
| ------------------------------ | ---------------------------------------------------------------- |
| `storage.sqlite_path`          | Local SQLite file. Default `~/.tokenpulse/tokenpulse.db`.        |
| `storage.turso_enabled`        | `false` uses local SQLite. `true` requires `TOKENPULSE_DB_URL`.  |
| `dashboard.host`               | Must be `127.0.0.1`.                                             |
| `dashboard.port`               | Positive integer. Default `8787`.                                |
| `privacy.store_raw_prompts`    | Must be `false` in v0.1.                                         |
| `ingest.dedup_window_ms`       | Duplicate-hook window in milliseconds.                           |
| `ingest.orphan_after_ms`       | Age after which a still-running subagent is treated as orphaned. |
| `ingest.jsonl_max_line_bytes`  | JSONL lines longer than this are rejected.                       |
| `adapters.grok-build.enabled`  | Boolean toggle stored in config.                                 |
| `adapters.claude-code.enabled` | Boolean toggle stored in config.                                 |

Local SQLite is the default. Optional Turso Cloud uses environment variables, never committed secrets:

```bash
export TOKENPULSE_DB_URL="libsql://your-db.turso.io"
export TOKENPULSE_DB_AUTH_TOKEN="your-token"
```

Then set `"turso_enabled": true` in the config file. A remote URL (`libsql:`, `https:`, `http:`, `wss:`, or `ws:`) also requires `TOKENPULSE_DB_AUTH_TOKEN`.

Secret lookup order:

1. Process environment (`TOKENPULSE_DB_URL`, `TOKENPULSE_DB_AUTH_TOKEN`)
2. `~/.tokenpulse/.env`, only when the file mode is `0600`

```bash
mkdir -p ~/.tokenpulse
chmod 700 ~/.tokenpulse
cat > ~/.tokenpulse/.env <<'EOF'
TOKENPULSE_DB_URL=libsql://your-db.turso.io
TOKENPULSE_DB_AUTH_TOKEN=your-token
EOF
chmod 600 ~/.tokenpulse/.env
```

`.env` and `.env.*` are gitignored. Commit variable names only.

### 3. CLI commands

Adapter ids are `grok-build` and `claude-code`. The only ingest/hook flag is `--adapter`. Replace `npx tsx src/cli/main.ts` with `npx tokenpulse` or `node dist/cli/main.js` after `npm run build`.

**`ingest`** reads one JSON object, a hook payload, or JSONL on stdin and prints `{ "accepted", "deduped", "rejected" }`. Exit `0` on success, `2` on error.

```bash
printf '%s\n' '{"event.name":"grok_code.api_request","session.id":"sess-1","event.timestamp":"2026-12-26T00:00:01Z","model":"grok-4","input_tokens":11,"output_tokens":5,"reasoning_tokens":2,"request_id":"req-1"}' \
  | npx tsx src/cli/main.ts ingest --adapter grok-build
```

```bash
printf '%s\n' '{"hook_event_name":"SessionStart","session_id":"sess-claude","cwd":"/tmp"}' \
  | npx tsx src/cli/main.ts ingest --adapter claude-code
```

**`status`** prints one metrics line from the database:

```bash
npx tsx src/cli/main.ts status
```

Example output:

```text
input=11 output=5 reasoning=2 live_subagents=0
```

Help lists `status [--session <id>]`. The current `status` command prints database-wide totals and does not apply `--session`.

**`status-line`** and **`statusLine`** print the same metrics line. They accept optional JSON on stdin and ignore prompt fields. If the local SQLite file is missing or unreadable, they print `tokenpulse unavailable` and still exit `0`.

```bash
npx tsx src/cli/main.ts status-line </dev/null
npx tsx src/cli/main.ts statusLine </dev/null
```

**`hook`** is the coding-agent entrypoint. It reads hook JSON on stdin, writes empty stdout, and always exits `0`, including after a parse failure, so a hook never blocks the agent.

```bash
npx tsx src/cli/main.ts hook --adapter grok-build
npx tsx src/cli/main.ts hook --adapter claude-code
```

**`serve`** starts the loopback dashboard API and prints `http://127.0.0.1:<port>`. It stays up until SIGINT or SIGTERM.

```bash
npx tsx src/cli/main.ts serve
```

**`mcp`** starts the metrics-only MCP server on stdio. A live MCP client can keep stdin open and complete the JSON-RPC handshake.

```bash
npx tsx src/cli/main.ts mcp
```

Unknown commands print `unknown_command` and exit `2`. An unknown adapter prints `unknown_adapter` and exits `2`, except `hook`, which still exits `0`.

### 4. Wiring into Grok Build and Claude Code

Use official hooks only. Point each hook at an absolute TokenPulse command so the agent can find the checkout. Compile first, or call `npx tsx` with the absolute `src/cli/main.ts` path.

Official events TokenPulse currently parses:

- Grok Build: `SessionStart`, `SessionEnd`, `SubagentStart`, `SubagentStop`, `PostToolUse` (MCP tools)
- Claude Code: `SessionStart`, `SessionEnd`, `SubagentStart`, `SubagentStop`, `PostToolUse`

Grok Build project or user hooks (`<repo>/.grok/hooks/*.json` or `~/.grok/hooks/*.json`):

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter grok-build"
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter grok-build"
          }
        ]
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter grok-build"
          }
        ]
      }
    ],
    "SubagentStop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter grok-build"
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter grok-build"
          }
        ]
      }
    ]
  }
}
```

Claude Code user or project settings (`~/.claude/settings.json` or `.claude/settings.json`):

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter claude-code"
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter claude-code"
          }
        ]
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter claude-code"
          }
        ]
      }
    ],
    "SubagentStop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter claude-code"
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js hook --adapter claude-code"
          }
        ]
      }
    ]
  }
}
```

When Grok Build `[compat.claude] hooks = true` (the documented default), the same Claude hook command can fire from both agents. TokenPulse deduplicates those events inside `ingest.dedup_window_ms`.

Grok Build status line in `~/.grok/config.toml`:

```toml
[ui.status_line]
type = "command"
command = "node /absolute/path/to/tokenpulse/dist/cli/main.js status-line"
```

Claude Code status line in `~/.claude/settings.json`:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node /absolute/path/to/tokenpulse/dist/cli/main.js statusLine"
  }
}
```

MCP server for Grok Bot and coding agents. TokenPulse exposes three tools:

- `tokenpulse_live_snapshot` — live metrics snapshot; optional `{ "session_id": string }`
- `tokenpulse_query_usage` — historical usage; required `from`, `to`, `group_by` (`adapter` \| `session` \| `skill` \| `mcp_tool`); optional `adapter_id`
- `tokenpulse_log_cloud_run` — upsert one outer Cloud Agent run (`session_id`, `run_id`, `host_kind: "cloud-vm"`, `started_at`, `status`; optional `ended_at` and token counts)

Grok Build Terminal UI (`~/.grok/config.toml` or project `.grok/config.toml`):

```toml
[mcp_servers.tokenpulse]
command = "node"
args = ["/absolute/path/to/tokenpulse/dist/cli/main.js", "mcp"]
```

Grok Build Agents Window (`.cursor/mcp.json` or `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "tokenpulse": {
      "command": "node",
      "args": ["/absolute/path/to/tokenpulse/dist/cli/main.js", "mcp"]
    }
  }
}
```

Claude Code project MCP file (`.mcp.json`):

```json
{
  "mcpServers": {
    "tokenpulse": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/tokenpulse/dist/cli/main.js", "mcp"]
    }
  }
}
```

### 5. Local dashboard API (loopback only)

```bash
npx tsx src/cli/main.ts serve
```

The server binds `127.0.0.1` only. Default URL: `http://127.0.0.1:8787`.

| Method        | Path                          | Result                                                                                  |
| ------------- | ----------------------------- | --------------------------------------------------------------------------------------- |
| `GET`         | `/api/snapshot`               | JSON metrics snapshot                                                                   |
| `GET`         | `/api/events`                 | Server-Sent Events stream; first event is named `metrics` and carries the same snapshot |
| `GET`         | any other path, including `/` | `404` `{ "error": "not_found" }`                                                        |
| other methods | any path                      | `405` `{ "error": "method_not_allowed" }`                                               |

```bash
curl -sS http://127.0.0.1:8787/api/snapshot
curl -sS -N http://127.0.0.1:8787/api/events
```

Snapshot fields: `generated_at`, `remote_status`, `live_subagent_count`, `running_runs`, `concurrency_series`, `tokens`, `by_adapter`.

The browser HTML/CSS/JS dashboard UI (`story_0016`) and Playwright end-to-end tests (`story_0017`) are next in Sprints 4 and 5. Until then, use the JSON and SSE endpoints.

### 6. Terms of use and privacy guarantees

1. Metrics-only by default (`privacy.store_raw_prompts: false`). TokenPulse stores counts, ids, and timestamps. It does not store raw prompts, code bodies, or secrets.
2. TokenPulse never reads, stores, or reuses OAuth tokens, session cookies, or login credentials from any coding agent.
3. TokenPulse never patches or modifies a coding-agent binary or runtime, and never proxies model calls through a subscription CLI.
4. TokenPulse consumes only official hooks, OpenTelemetry exports, local transcript logs, or documented APIs.

Keep Turso credentials in the process environment or in `~/.tokenpulse/.env` with mode `0600`. Keep the dashboard on `127.0.0.1`.

### Using TokenPulse in Grok Build cloud sandboxes

Cloud Agent virtual machines share metrics through Turso. Put the secret names `TOKENPULSE_DB_URL` and `TOKENPULSE_DB_AUTH_TOKEN` in the sandbox environment, and set `"turso_enabled": true` in config. Install Grok Build hooks inside the sandbox at `.grok/hooks/*.json` so official session, subagent, and tool events call `tokenpulse hook --adapter grok-build`. Grok Bot records the outer Cloud Agent run with the MCP tool `tokenpulse_log_cloud_run`.

## How to develop

```bash
npm ci
npm run build
npm run check
```

See `env.md` for measured runtime versions and every check command.

## Spec artifacts

- Locked specification: `docs/spec/tokenpulse-mvp-v0.1.md`
- Product Requirements Document: `docs/prd/prd_0001.md`
- Story cards: `docs/stories/`
- Feature Map: `feature-map.yaml`
- Deep review: `docs/spec/deep-review-v0.1.md`

## Legend

- **API:** application programming interface, the contract a program uses to talk to another program.
- **CLI:** command-line interface, a command a human or an agent can run with explicit arguments.
- **MCP:** Model Context Protocol, a standard way for an agent to call external tools.
- **MVP:** minimal viable product, the smallest slice that proves the goal.
- **TUI:** terminal user interface, a live text dashboard in the terminal. Out of scope for v0.1.
