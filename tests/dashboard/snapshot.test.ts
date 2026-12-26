import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import type { NormalizedEvent } from "../../src/adapters/types.js";
import { readMetricsSnapshot } from "../../src/dashboard/snapshot.js";
import { applyEvents } from "../../src/ingest/apply.js";
import { recordSubagentStart } from "../../src/runs/subagents.js";
import { openStorage } from "../../src/storage/client.js";

const tempDirs: string[] = [];

async function openTemp(): Promise<Client> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-snapshot-"));
  tempDirs.push(dir);
  return openStorage({ sqlitePath: join(dir, "metrics.db"), tursoEnabled: false });
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

function tokenEvent(): NormalizedEvent {
  return {
    kind: "token_usage",
    adapter_id: "grok-build",
    session_id: "sess-1",
    run_id: "sess-1",
    observed_at: "2026-12-26T00:00:00Z",
    idempotency_parts: ["grok-build", "sess-1"],
    source_channel: "otel",
    request_id: "req-snap",
    input_tokens: 11,
    output_tokens: 5,
    reasoning_tokens: 2,
  };
}

describe("readMetricsSnapshot happy path", () => {
  it("returns token breakdowns and the live subagent count", async () => {
    const client = await openTemp();
    await applyEvents(client, [tokenEvent()]);
    await recordSubagentStart(client, {
      session_id: "sess-1",
      run_id: "sub-1",
      adapter_id: "grok-build",
      started_at: "2026-12-26T00:00:00.000Z",
    });
    const snapshot = await readMetricsSnapshot(client, "2026-12-26T00:00:04.000Z");
    expect(snapshot.tokens.input).toBe(11);
    expect(snapshot.tokens.output).toBe(5);
    expect(snapshot.tokens.reasoning_exact).toBe(2);
    expect(snapshot.live_subagent_count).toBe(1);
    expect(snapshot.running_runs[0]?.live_duration_ms).toBe(4000);
    client.close();
  });
});

describe("readMetricsSnapshot safeguarding", () => {
  it("never includes prompt text in the snapshot object", async () => {
    const client = await openTemp();
    await applyEvents(client, [tokenEvent()]);
    const snapshot = await readMetricsSnapshot(client, "2026-12-26T00:00:04.000Z");
    expect(JSON.stringify(snapshot)).not.toContain("prompt");
    client.close();
  });
});
