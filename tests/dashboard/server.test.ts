import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import type { NormalizedEvent } from "../../src/adapters/types.js";
import {
  DashboardBindError,
  startDashboardServer,
  type DashboardServer,
} from "../../src/dashboard/server.js";
import { applyEvents } from "../../src/ingest/apply.js";
import { recordSubagentStart } from "../../src/runs/subagents.js";
import { openStorage } from "../../src/storage/client.js";

const tempDirs: string[] = [];
const servers: DashboardServer[] = [];

async function openTemp(): Promise<Client> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-dashboard-"));
  tempDirs.push(dir);
  return openStorage({ sqlitePath: join(dir, "metrics.db"), tursoEnabled: false });
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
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
    request_id: "req-dash",
    input_tokens: 11,
    output_tokens: 5,
    reasoning_tokens: 2,
  };
}

function decodeChunk(value: unknown): string {
  return value instanceof Uint8Array ? new TextDecoder().decode(value) : "";
}

async function startTemp(
  client: Client,
  readSnapshot?: () => Promise<never>,
): Promise<DashboardServer> {
  const server = await startDashboardServer({
    host: "127.0.0.1",
    port: 0,
    client,
    now: () => "2026-12-26T00:00:04.000Z",
    ...(readSnapshot === undefined ? {} : { readSnapshot }),
  });
  servers.push(server);
  return server;
}

describe("startDashboardServer happy path", () => {
  it("returns the locked snapshot JSON with live subagent count and tokens", async () => {
    const client = await openTemp();
    await applyEvents(client, [tokenEvent()]);
    await recordSubagentStart(client, {
      session_id: "sess-1",
      run_id: "sub-1",
      adapter_id: "grok-build",
      started_at: "2026-12-26T00:00:00.000Z",
    });
    const server = await startTemp(client);
    const response = await fetch(
      `http://127.0.0.1:${String(server.port)}/api/snapshot`,
    );
    const body = (await response.json()) as {
      live_subagent_count: number;
      tokens: { input: number; output: number; reasoning_exact: number };
    };
    expect(response.status).toBe(200);
    expect(body.live_subagent_count).toBe(1);
    expect(body.tokens.input).toBe(11);
    expect(body.tokens.output).toBe(5);
    expect(body.tokens.reasoning_exact).toBe(2);
    client.close();
  });

  it("streams metrics events from GET /api/events", async () => {
    const client = await openTemp();
    await applyEvents(client, [tokenEvent()]);
    const server = await startTemp(client);
    const response = await fetch(`http://127.0.0.1:${String(server.port)}/api/events`);
    const reader = response.body?.getReader();
    const chunk = await reader?.read();
    const text = decodeChunk(chunk?.value);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(text).toContain("event: metrics");
    expect(text).toContain('"input":11');
    await reader?.cancel();
    client.close();
  });
});

describe("startDashboardServer unhappy path", () => {
  it("returns HTTP 500 with snapshot_failed when the snapshot query fails", async () => {
    const client = await openTemp();
    const server = await startTemp(client, () => Promise.reject(new Error("query")));
    const response = await fetch(
      `http://127.0.0.1:${String(server.port)}/api/snapshot`,
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "snapshot_failed" });
    client.close();
  });

  it("fails before listen when the bind host is not 127.0.0.1", async () => {
    const client = await openTemp();
    await expect(
      startDashboardServer({ host: "0.0.0.0", port: 0, client }),
    ).rejects.toBeInstanceOf(DashboardBindError);
    client.close();
  });
});

describe("startDashboardServer safeguarding", () => {
  it("keeps prompt text out of API responses", async () => {
    const client = await openTemp();
    await applyEvents(client, [tokenEvent()]);
    const server = await startTemp(client);
    const snapshot = await fetch(
      `http://127.0.0.1:${String(server.port)}/api/snapshot`,
    );
    const events = await fetch(`http://127.0.0.1:${String(server.port)}/api/events`);
    const reader = events.body?.getReader();
    const chunk = await reader?.read();
    const eventText = decodeChunk(chunk?.value);
    expect(await snapshot.text()).not.toContain("prompt");
    expect(eventText).not.toContain("prompt");
    await reader?.cancel();
    client.close();
  });

  it("refuses to start on 0.0.0.0", async () => {
    const client = await openTemp();
    await expect(
      startDashboardServer({ host: "0.0.0.0", port: 8787, client }),
    ).rejects.toMatchObject({ code: "invalid_bind_host" });
    client.close();
  });
});
