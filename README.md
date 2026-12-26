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

## How to develop

```bash
npm ci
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
