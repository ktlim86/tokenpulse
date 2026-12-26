import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "@libsql/client";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "../../src/storage/client.js";
import {
  concurrencySeries,
  listSubagentHistory,
  liveDurationMs,
  liveSubagentCount,
  recordSubagentStart,
  recordSubagentStop,
} from "../../src/runs/subagents.js";

const runFolders: string[] = [];

async function openRunDb(): Promise<Client> {
  const folder = await mkdtemp(join(tmpdir(), "tp-runs-"));
  runFolders.push(folder);
  const sqlitePath = join(folder, "runs.sqlite");
  return openStorage({ sqlitePath, tursoEnabled: false });
}

afterEach(async () => {
  while (runFolders.length > 0) {
    const folder = runFolders.pop();
    if (folder !== undefined) {
      await rm(folder, { recursive: true, force: true });
    }
  }
});

const START = {
  session_id: "sess-1",
  run_id: "sub-1",
  adapter_id: "grok-build" as const,
  agent_type: "explore",
  started_at: "2026-12-26T00:00:00.000Z",
};

describe("recordSubagentStart and stop happy path", () => {
  it("creates a running row and increases live count by 1", async () => {
    const client = await openRunDb();
    await recordSubagentStart(client, START);
    const rows = await client.execute(
      "SELECT status, agent_role FROM agent_runs WHERE run_id = ?",
      ["sub-1"],
    );
    expect(rows.rows[0]?.["status"]).toBe("running");
    expect(rows.rows[0]?.["agent_role"]).toBe("subagent");
    expect(await liveSubagentCount(client)).toBe(1);
    client.close();
  });

  it("sets completed, writes duration_ms, and decreases live count by 1", async () => {
    const client = await openRunDb();
    await recordSubagentStart(client, START);
    await recordSubagentStop(client, {
      run_id: "sub-1",
      session_id: "sess-1",
      adapter_id: "grok-build",
      ended_at: "2026-12-26T00:00:05.000Z",
    });
    const rows = await client.execute(
      "SELECT status, duration_ms FROM agent_runs WHERE run_id = ?",
      ["sub-1"],
    );
    expect(rows.rows[0]?.["status"]).toBe("completed");
    expect(rows.rows[0]?.["duration_ms"]).toBe(5000);
    expect(await liveSubagentCount(client)).toBe(0);
    client.close();
  });
});

describe("recordSubagentStop unhappy path", () => {
  it("creates an orphaned history row for a stop without a start", async () => {
    const client = await openRunDb();
    await recordSubagentStop(client, {
      run_id: "sub-missing",
      session_id: "sess-1",
      adapter_id: "grok-build",
      ended_at: "2026-12-26T00:00:05.000Z",
    });
    const history = await listSubagentHistory(client);
    expect(history).toHaveLength(1);
    expect(history[0]?.status).toBe("orphaned");
    expect(await liveSubagentCount(client)).toBe(0);
    client.close();
  });

  it("does not create a second running row for a repeated start", async () => {
    const client = await openRunDb();
    await recordSubagentStart(client, START);
    await recordSubagentStart(client, START);
    const rows = await client.execute(
      "SELECT COUNT(*) AS n FROM agent_runs WHERE run_id = ? AND status = ?",
      ["sub-1", "running"],
    );
    expect(rows.rows[0]?.["n"]).toBe(1);
    expect(await liveSubagentCount(client)).toBe(1);
    client.close();
  });
});

describe("subagent live duration", () => {
  it("computes live duration at read time without writing duration_ms", async () => {
    const client = await openRunDb();
    await recordSubagentStart(client, START);
    const live = await liveDurationMs(client, "sub-1", "2026-12-26T00:00:04.000Z");
    const rows = await client.execute(
      "SELECT duration_ms, status FROM agent_runs WHERE run_id = ?",
      ["sub-1"],
    );
    expect(live).toBe(4000);
    expect(rows.rows[0]?.["duration_ms"]).toBeNull();
    expect(rows.rows[0]?.["status"]).toBe("running");
    client.close();
  });
});

describe("subagent concurrency series", () => {
  it("builds a 5-second concurrency series and lists completed history", async () => {
    const client = await openRunDb();
    await recordSubagentStart(client, START);
    await recordSubagentStart(client, {
      ...START,
      run_id: "sub-2",
      started_at: "2026-12-26T00:00:02.000Z",
    });
    await recordSubagentStop(client, {
      run_id: "sub-1",
      session_id: "sess-1",
      adapter_id: "grok-build",
      ended_at: "2026-12-26T00:00:06.000Z",
    });
    const series = await concurrencySeries(
      client,
      "2026-12-26T00:00:00.000Z",
      "2026-12-26T00:00:10.000Z",
    );
    expect(series[0]?.bucket_start).toBe("2026-12-26T00:00:00.000Z");
    expect(series.some((bucket) => bucket.running_count === 2)).toBe(true);
    const history = await listSubagentHistory(client);
    expect(
      history.some((row) => row.run_id === "sub-1" && row.status === "completed"),
    ).toBe(true);
    client.close();
  });
});
