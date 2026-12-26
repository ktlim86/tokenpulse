import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import { claudeCodeAdapter } from "../../src/adapters/claude_code.js";
import { grokBuildAdapter } from "../../src/adapters/grok_build.js";
import { ingestDedupedHooks, sightingFromHook } from "../../src/ingest/dedup.js";
import { openStorage } from "../../src/storage/client.js";

const WINDOW_MS = 2000;
const tempDirs: string[] = [];

async function openTemp(): Promise<Client> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-hook-dedup-"));
  tempDirs.push(dir);
  return openStorage({ sqlitePath: join(dir, "metrics.db"), tursoEnabled: false });
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

function grokHook(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    hook_event_name: "PostToolUse",
    sessionId: "sess-g",
    cwd: "/tmp/ws",
    timestamp: "2026-12-26T00:00:00.000Z",
    tool_name: "mcp_tool",
    mcp_tool_name: "search",
    tool_use_id: "tool-shared",
    tool_input: "secret grok args",
    prompt: "secret grok prompt",
    ...overrides,
  };
}

function claudeHook(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    hook_event_name: "PostToolUse",
    session_id: "sess-c",
    cwd: "/tmp/ws",
    timestamp: "2026-12-26T00:00:00.250Z",
    tool_name: "mcp__docs__search",
    mcp_tool_name: "search",
    tool_use_id: "tool-shared",
    tool_input: "secret claude args",
    prompt: "secret claude prompt",
    ...overrides,
  };
}

async function mcpCount(client: Client): Promise<number> {
  const result = await client.execute("SELECT COUNT(*) AS n FROM mcp_calls");
  const value = result.rows[0]?.["n"];
  return typeof value === "number" ? value : Number(value);
}

describe("hook dedup double fire", () => {
  it("collapses a Grok Build and Claude Code double fire into one stored row", async () => {
    const client = await openTemp();
    const grokPayload = grokHook();
    const claudePayload = claudeHook();
    expect(grokBuildAdapter.parseHook(grokPayload)).toHaveLength(1);
    expect(claudeCodeAdapter.parseHook(claudePayload)).toHaveLength(1);
    const first = await ingestDedupedHooks(
      client,
      [sightingFromHook("grok-build", grokPayload)],
      WINDOW_MS,
    );
    const totalsAfterFirst = await mcpCount(client);
    const second = await ingestDedupedHooks(
      client,
      [sightingFromHook("claude-code", claudePayload)],
      WINDOW_MS,
    );
    expect(first.accepted).toBe(1);
    expect(second.deduped).toBe(1);
    expect(await mcpCount(client)).toBe(totalsAfterFirst);
    expect(totalsAfterFirst).toBe(1);
    client.close();
  });
});

describe("hook dedup unhappy path", () => {
  it("stores both events when tool_use_id values differ", async () => {
    const client = await openTemp();
    await ingestDedupedHooks(
      client,
      [sightingFromHook("grok-build", grokHook())],
      WINDOW_MS,
    );
    await ingestDedupedHooks(
      client,
      [sightingFromHook("claude-code", claudeHook({ tool_use_id: "tool-other" }))],
      WINDOW_MS,
    );
    expect(await mcpCount(client)).toBe(2);
    client.close();
  });

  it("stores both events when the second arrives outside the window", async () => {
    const client = await openTemp();
    await ingestDedupedHooks(
      client,
      [sightingFromHook("grok-build", grokHook())],
      WINDOW_MS,
    );
    await ingestDedupedHooks(
      client,
      [
        sightingFromHook(
          "claude-code",
          claudeHook({ timestamp: "2026-12-26T00:00:03.000Z" }),
        ),
      ],
      WINDOW_MS,
    );
    expect(await mcpCount(client)).toBe(2);
    client.close();
  });
});

describe("hook dedup safeguarding", () => {
  it("does not persist prompt text while deduplicating", async () => {
    const client = await openTemp();
    await ingestDedupedHooks(
      client,
      [sightingFromHook("grok-build", grokHook())],
      WINDOW_MS,
    );
    const dump = await client.execute("SELECT * FROM mcp_calls");
    expect(JSON.stringify(dump.rows)).not.toContain("secret grok prompt");
    expect(JSON.stringify(dump.rows)).not.toContain("secret grok args");
    client.close();
  });
});
