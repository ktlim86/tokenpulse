import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import type { NormalizedEvent } from "../../src/adapters/types.js";
import { openStorage } from "../../src/storage/client.js";
import { applyEvents, usageIdFor } from "../../src/ingest/apply.js";

const tempDirs: string[] = [];

async function openTemp(): Promise<Client> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-apply-"));
  tempDirs.push(dir);
  return openStorage({ sqlitePath: join(dir, "metrics.db"), tursoEnabled: false });
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

function tokenEvent(overrides: Partial<NormalizedEvent> = {}): NormalizedEvent {
  return {
    kind: "token_usage",
    adapter_id: "grok-build",
    session_id: "sess-1",
    run_id: "sess-1",
    observed_at: "2026-12-26T00:00:00Z",
    idempotency_parts: ["grok-build", "sess-1"],
    source_channel: "otel",
    request_id: "req-1",
    model_id: "grok-4",
    input_tokens: 10,
    output_tokens: 4,
    reasoning_tokens: 2,
    ...overrides,
  };
}

async function count(client: Client, table: string): Promise<number> {
  const result = await client.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  const value = result.rows[0]?.["n"];
  return typeof value === "number" ? value : Number(value);
}

describe("applyEvents happy path", () => {
  it("inserts one token_usage row keyed by the locked usage_id", async () => {
    const client = await openTemp();
    const event = tokenEvent();
    const result = await applyEvents(client, [event]);
    const rows = await client.execute("SELECT usage_id FROM token_usage");
    expect(result.accepted).toBe(1);
    expect(rows.rows[0]?.["usage_id"]).toBe(usageIdFor(event));
    client.close();
  });

  it("inserts mcp_call and skill_usage rows keyed by their locked ids", async () => {
    const client = await openTemp();
    const result = await applyEvents(client, [
      {
        kind: "mcp_call",
        adapter_id: "claude-code",
        session_id: "sess-2",
        run_id: "sess-2",
        observed_at: "2026-12-26T00:00:01Z",
        idempotency_parts: ["claude-code", "sess-2"],
        mcp_tool_name: "search",
        tokens_source: "estimated",
      },
      {
        kind: "skill_usage",
        adapter_id: "claude-code",
        session_id: "sess-2",
        run_id: "sess-2",
        observed_at: "2026-12-26T00:00:02Z",
        idempotency_parts: ["claude-code", "sess-2"],
        skill_name: "write-clean-codes",
        trigger: "slash_command",
      },
    ]);
    expect(result.accepted).toBe(2);
    expect(await count(client, "mcp_calls")).toBe(1);
    expect(await count(client, "skill_usages")).toBe(1);
    client.close();
  });
});

describe("applyEvents idempotency", () => {
  it("leaves row counts unchanged when the same event is replayed", async () => {
    const client = await openTemp();
    const event = tokenEvent();
    await applyEvents(client, [event]);
    await applyEvents(client, [event]);
    expect(await count(client, "token_usage")).toBe(1);
    client.close();
  });

  it("skips a later hook token row when an OpenTelemetry row already has the request_id", async () => {
    const client = await openTemp();
    await applyEvents(client, [tokenEvent({ source_channel: "otel" })]);
    await applyEvents(client, [
      tokenEvent({ source_channel: "hook", observed_at: "2026-12-26T00:00:09Z" }),
    ]);
    expect(await count(client, "token_usage")).toBe(1);
    const rows = await client.execute("SELECT source_channel FROM token_usage");
    expect(rows.rows[0]?.["source_channel"]).toBe("otel");
    client.close();
  });
});

describe("applyEvents unhappy path", () => {
  it("rejects and counts an event missing session_id", async () => {
    const client = await openTemp();
    const broken = { ...tokenEvent(), session_id: "" };
    const result = await applyEvents(client, [broken]);
    expect(result.rejected).toBe(1);
    expect(result.accepted).toBe(0);
    expect(await count(client, "token_usage")).toBe(0);
    client.close();
  });

  it("returns a visible error when writing against a closed database", async () => {
    const client = await openTemp();
    client.close();
    const result = await applyEvents(client, [tokenEvent()]);
    expect(result.error).toBe("storage_write_failed");
    expect(result.accepted).toBe(0);
  });
});

describe("applyEvents safeguarding", () => {
  it("writes only redacted metrics fields", async () => {
    const client = await openTemp();
    const payload = { ...tokenEvent(), prompt: "do not store this" };
    await applyEvents(client, [payload]);
    const schema = await client.execute(
      "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL",
    );
    const sql = schema.rows
      .map((row) => (typeof row["sql"] === "string" ? row["sql"] : ""))
      .join("\n");
    expect(sql.toLowerCase()).not.toContain("prompt");
    const rows = await client.execute("SELECT * FROM token_usage");
    expect(JSON.stringify(rows.rows)).not.toContain("do not store this");
    client.close();
  });

  it("rolls back a partial multi-row write", async () => {
    const client = await openTemp();
    const result = await applyEvents(client, [
      tokenEvent({ request_id: "req-a" }),
      {
        kind: "skill_usage",
        adapter_id: "grok-build",
        session_id: "sess-1",
        run_id: "sess-1",
        observed_at: "2026-12-26T00:00:03Z",
        idempotency_parts: ["grok-build", "sess-1"],
        skill_name: "",
      },
    ]);
    expect(result.error).toBe("storage_write_failed");
    expect(await count(client, "token_usage")).toBe(0);
    expect(await count(client, "sessions")).toBe(0);
    client.close();
  });
});
