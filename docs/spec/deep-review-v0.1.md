# Deep review: TokenPulse MVP v0.1

- Task ID: `8af4a327e2ec`
- Date: 2026-12-26
- Artifacts reviewed: `docs/spec/tokenpulse-mvp-v0.1.md`, `docs/prd/prd_0001.md`, `docs/stories/story_0001.md` through `docs/stories/story_0017.md`, `feature-map.yaml`
- Verdict: holds up with fixes

## Claim

The locked v0.1 specification, Product Requirements Document, story cards, and Feature Map can be built with no judgement calls, with non-overlapping paths, and without Terms of Use leaks.

## Assumptions

- Provider field names stay as documented on 2026-12-26.
- Grok Build and Claude Code session ids are not the same value.
- No TokenPulse product runtime exists yet, so latency and throughput stay unmeasured.

## What was checked

- Ambiguous rules that a builder would have to guess
- Double-counting from dual hooks and from OpenTelemetry plus transcripts
- Schema gaps for MCP, skills, exact versus estimated tokens, and Cloud Agent runs
- Overlapping `owned_paths` inside each sprint
- Feature Map cycles, sprint totals, and critical path
- Terms of Use red lines
- Missing failure modes

Mechanical Feature Map check on 2026-12-26:

- overlapping `owned_paths`: none
- cycles: none
- sprint totals match the sum of story points
- critical path story points: 31

## Issues found and fixed

1. **Major — OpenTelemetry plus hook double count.** The first spec deduped hooks only. A token row from OpenTelemetry and a later transcript row for the same request could both insert. Fix: OpenTelemetry wins for a shared `request_id`. Story `story_0005` now tests that rule.
2. **Major — weak hook dedup without `tool_use_id`.** Matching only adapter, event name, cwd, and time could collapse two different tools. Fix: also require the normalized tool name. If the tool name is absent, do not drop the event.
3. **Major — Claude thinking-token wording.** The first spec mixed `est_output_tokens` with missing thinking counts. Fix: missing thinking counts leave `reasoning_tokens` `NULL`. `reasoning_source` is `exact` only when a provider reasoning count exists.
4. **Major — MCP and skill ingest missing from adapter stories.** The schema had `mcp_calls` and `skill_usages`, but stories `story_0006` and `story_0007` did not require those events. Fix: added MCP, skill, and schema-overhead acceptance criteria. Story `story_0005` now writes those event kinds.
5. **Major — snapshot omitted `remote_status`.** Failure handling required a degraded Turso flag that the snapshot JSON did not name. Fix: snapshot JSON now includes `remote_status`.
6. **Minor — CLI hook command depended on ingest only.** `tokenpulse hook --adapter` needs both adapters. Fix: `story_0012` now depends on `story_0006` and `story_0007`. Sprint stays 2.

## Remaining open items

- Latency, throughput, and reliability numbers stay `unknown until measured on real artifact`. The check commands are named in the specification.
- Tokenizer choice is deferred until `build` measures a documented tokenizer.
- Provider docs can change after 2026-12-26. `build` must re-read the live docs before coding adapters.

## What would change this verdict

A provider document that already exposes Claude thinking tokens as a separate field, or a live TokenPulse binary whose measured latency misses a later locked budget.

## What is strong

- Terms of Use red lines are copied into the specification, Product Requirements Document, and README.
- Story points stay on the Fibonacci scale and no card exceeds 8.
- Duration fields are blank.
- Out-of-scope items match the owner's locked decisions, including TUI and alert thresholds.

## Legend

- **MCP:** Model Context Protocol, a standard way for an agent to call external tools.
- **MVP:** minimal viable product, the smallest slice that proves the goal.
- **TUI:** terminal user interface, a live text dashboard in the terminal.
