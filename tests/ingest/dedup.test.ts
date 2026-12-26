import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "@libsql/client";
import { openStorage } from "../../src/storage/client.js";
import {
  filterDuplicateHooks,
  hookFingerprint,
  ingestDedupedHooks,
  type HookSighting,
} from "../../src/ingest/dedup.js";

const WINDOW_MS = 2000;
const tempDirs: string[] = [];

async function openDedupDb(): Promise<Client> {
  const folder = await mkdtemp(join(tmpdir(), "tp-dedup-"));
  tempDirs.push(folder);
  return openStorage({
    tursoEnabled: false,
    sqlitePath: join(folder, "dedup.db"),
  });
}

afterEach(async () => {
  const pending = tempDirs.splice(0);
  await Promise.all(
    pending.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

function omitKeys(
  value: HookSighting,
  keys: Array<"tool_use_id" | "tool_name">,
): HookSighting {
  const next: HookSighting = {
    adapter_id: value.adapter_id,
    session_id: value.session_id,
    event_name: value.event_name,
    observed_at: value.observed_at,
  };
  if (!keys.includes("tool_use_id") && value.tool_use_id !== undefined) {
    next.tool_use_id = value.tool_use_id;
  }
  if (value.cwd !== undefined) {
    next.cwd = value.cwd;
  }
  if (!keys.includes("tool_name") && value.tool_name !== undefined) {
    next.tool_name = value.tool_name;
  }
  return next;
}

function sighting(overrides: Partial<HookSighting> = {}): HookSighting {
  return {
    adapter_id: "grok-build",
    session_id: "sess-g",
    event_name: "PostToolUse",
    observed_at: "2026-12-26T00:00:00.000Z",
    tool_use_id: "tool-1",
    cwd: "/tmp/ws",
    tool_name: "mcp__docs__search",
    ...overrides,
  };
}

describe("filterDuplicateHooks happy path", () => {
  it("keeps the first of two events that share tool_use_id and event name inside the window", () => {
    const first = sighting();
    const second = sighting({
      adapter_id: "claude-code",
      session_id: "sess-c",
      observed_at: "2026-12-26T00:00:00.400Z",
    });
    const result = filterDuplicateHooks([first, second], WINDOW_MS);
    expect(result.kept).toHaveLength(1);
    expect(result.deduped).toBe(1);
    expect(result.kept[0]?.adapter_id).toBe("grok-build");
  });
});

describe("filterDuplicateHooks unhappy path", () => {
  it("keeps both events when tool_use_id values differ", () => {
    const result = filterDuplicateHooks(
      [sighting(), sighting({ tool_use_id: "tool-2" })],
      WINDOW_MS,
    );
    expect(result.kept).toHaveLength(2);
    expect(result.deduped).toBe(0);
  });

  it("keeps both events when they fall outside the dedup window", () => {
    const result = filterDuplicateHooks(
      [
        sighting(),
        sighting({
          adapter_id: "claude-code",
          session_id: "sess-c",
          observed_at: "2026-12-26T00:00:03.000Z",
        }),
      ],
      WINDOW_MS,
    );
    expect(result.kept).toHaveLength(2);
    expect(result.deduped).toBe(0);
  });
});

describe("filterDuplicateHooks safeguarding", () => {
  it("builds the fingerprint from ids, event name, cwd, and time fields only", () => {
    const withPrompt = {
      ...sighting(),
      prompt: "never compare this prompt",
    };
    const withoutPrompt = sighting();
    expect(hookFingerprint(withPrompt)).toBe(hookFingerprint(withoutPrompt));
    expect(hookFingerprint(withPrompt)).not.toContain("never compare this prompt");
  });

  it("drops a missing tool_use_id pair only when adapters differ and cwd plus tool name match", () => {
    const grok = omitKeys(sighting(), ["tool_use_id"]);
    const claude = omitKeys(
      sighting({
        adapter_id: "claude-code",
        session_id: "sess-c",
        observed_at: "2026-12-26T00:00:00.200Z",
      }),
      ["tool_use_id"],
    );
    const dropped = filterDuplicateHooks([grok, claude], WINDOW_MS);
    expect(dropped.kept).toHaveLength(1);
    const unnamed = filterDuplicateHooks(
      [
        omitKeys(sighting(), ["tool_use_id", "tool_name"]),
        omitKeys(
          sighting({
            adapter_id: "claude-code",
            session_id: "sess-c",
            observed_at: "2026-12-26T00:00:00.200Z",
          }),
          ["tool_use_id", "tool_name"],
        ),
      ],
      WINDOW_MS,
    );
    expect(unnamed.kept).toHaveLength(2);
  });
});

describe("ingestDedupedHooks storage", () => {
  it("stores one mcp_calls row for a compat.claude double fire", async () => {
    const client = await openDedupDb();
    const grok = sighting();
    const claude = sighting({
      adapter_id: "claude-code",
      session_id: "sess-c",
      observed_at: "2026-12-26T00:00:00.300Z",
    });
    const first = await ingestDedupedHooks(client, [grok], WINDOW_MS);
    const afterFirst = await client.execute("SELECT COUNT(*) AS n FROM mcp_calls");
    const second = await ingestDedupedHooks(client, [claude], WINDOW_MS);
    const afterSecond = await client.execute("SELECT COUNT(*) AS n FROM mcp_calls");
    expect(first.accepted).toBe(1);
    expect(second.deduped).toBe(1);
    expect(second.accepted).toBe(0);
    expect(afterFirst.rows[0]?.["n"]).toBe(afterSecond.rows[0]?.["n"]);
    client.close();
  });
});
