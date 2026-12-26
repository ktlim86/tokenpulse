import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import type { NormalizedEvent } from "../../src/adapters/types.js";
import { applyEvents } from "../../src/ingest/apply.js";
import { handleMcpTool } from "../../src/mcp/server.js";
import { recordSubagentStart } from "../../src/runs/subagents.js";
import { openStorage } from "../../src/storage/client.js";

const tempDirs: string[] = [];

async function openTemp(): Promise<Client> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-mcp-"));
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
    request_id: "req-mcp",
    input_tokens: 11,
    output_tokens: 5,
    reasoning_tokens: 2,
  };
}

const cloudRun = {
  session_id: "cloud-sess",
  run_id: "cloud-run-1",
  host_kind: "cloud-vm" as const,
  started_at: "2026-12-26T01:00:00Z",
  status: "running" as const,
  input_tokens: 4,
  output_tokens: 1,
};

describe("handleMcpTool happy path", () => {
  it("returns the locked snapshot object from tokenpulse_live_snapshot", async () => {
    const client = await openTemp();
    await applyEvents(client, [tokenEvent()]);
    await recordSubagentStart(client, {
      session_id: "sess-1",
      run_id: "sub-1",
      adapter_id: "grok-build",
      started_at: "2026-12-26T00:00:00.000Z",
    });
    const snapshot = await handleMcpTool(client, "tokenpulse_live_snapshot", {});
    expect(snapshot["live_subagent_count"]).toBe(1);
    expect(snapshot["tokens"]).toMatchObject({ input: 11, output: 5 });
    client.close();
  });

  it("upserts one Cloud VM run by run_id", async () => {
    const client = await openTemp();
    const result = await handleMcpTool(client, "tokenpulse_log_cloud_run", cloudRun);
    const rows = await client.execute(
      "SELECT status FROM agent_runs WHERE run_id = ?",
      ["cloud-run-1"],
    );
    expect(result).toEqual({ accepted: true, run_id: "cloud-run-1" });
    expect(rows.rows[0]?.["status"]).toBe("running");
    client.close();
  });
});

describe("handleMcpTool unhappy path", () => {
  it("returns invalid_range when from is greater than to", async () => {
    const client = await openTemp();
    const result = await handleMcpTool(client, "tokenpulse_query_usage", {
      from: "2026-12-26T02:00:00Z",
      to: "2026-12-26T01:00:00Z",
      group_by: "adapter",
    });
    expect(result).toEqual({ error: "invalid_range" });
    client.close();
  });

  it("returns invalid_cloud_run when session_id is missing", async () => {
    const client = await openTemp();
    const result = await handleMcpTool(client, "tokenpulse_log_cloud_run", {
      run_id: "cloud-run-1",
      host_kind: "cloud-vm",
      started_at: "2026-12-26T01:00:00Z",
      status: "running",
    });
    expect(result).toEqual({ error: "invalid_cloud_run" });
    client.close();
  });
});

describe("handleMcpTool safeguarding", () => {
  it("never returns prompt text from MCP tools", async () => {
    const client = await openTemp();
    await applyEvents(client, [tokenEvent()]);
    const snapshot = await handleMcpTool(client, "tokenpulse_live_snapshot", {
      prompt: "secret mcp prompt",
    });
    expect(JSON.stringify(snapshot)).not.toContain("secret mcp prompt");
    expect(JSON.stringify(snapshot)).not.toContain("prompt");
    client.close();
  });

  it("leaves one row after retrying tokenpulse_log_cloud_run with the same payload", async () => {
    const client = await openTemp();
    await handleMcpTool(client, "tokenpulse_log_cloud_run", cloudRun);
    await handleMcpTool(client, "tokenpulse_log_cloud_run", cloudRun);
    const runs = await client.execute(
      "SELECT COUNT(*) AS n FROM agent_runs WHERE run_id = ?",
      ["cloud-run-1"],
    );
    const usage = await client.execute(
      "SELECT COUNT(*) AS n FROM token_usage WHERE run_id = ?",
      ["cloud-run-1"],
    );
    expect(runs.rows[0]?.["n"]).toBe(1);
    expect(usage.rows[0]?.["n"]).toBe(1);
    client.close();
  });
});
