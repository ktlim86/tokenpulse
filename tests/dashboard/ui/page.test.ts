import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  DASHBOARD_EMPTY_STATE,
  DASHBOARD_RECONNECT_MESSAGE,
  escapeDashboardText,
  isEmptySnapshot,
  isLoopbackDashboardHost,
  renderDashboardPage,
} from "../../../src/dashboard/ui/page.js";
import {
  startDashboardServer,
  type DashboardServer,
} from "../../../src/dashboard/server.js";
import type { MetricsSnapshot } from "../../../src/dashboard/snapshot.js";
import { openStorage } from "../../../src/storage/client.js";

const tempDirs: string[] = [];
const servers: DashboardServer[] = [];
const assetDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../src/dashboard/ui/assets",
);

async function openTemp(): Promise<Client> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-dashboard-ui-"));
  tempDirs.push(dir);
  return openStorage({ sqlitePath: join(dir, "metrics.db"), tursoEnabled: false });
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

function emptySnapshot(): MetricsSnapshot {
  return {
    generated_at: "2026-12-26T00:00:00Z",
    remote_status: "ok",
    live_subagent_count: 0,
    running_runs: [],
    concurrency_series: [{ bucket_start: "2026-12-26T00:00:00Z", running_count: 0 }],
    tokens: {
      input: 0,
      output: 0,
      reasoning_exact: 0,
      reasoning_estimated: 0,
      mcp_in: 0,
      mcp_out: 0,
      mcp_schema: 0,
      skill_estimated: 0,
    },
    by_adapter: [],
  };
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

describe("renderDashboardPage happy path", () => {
  it("includes the live subagent count region", () => {
    expect(renderDashboardPage()).toContain('aria-label="Live subagent count"');
  });

  it("includes the token breakdown region", () => {
    expect(renderDashboardPage()).toContain('aria-label="Token breakdown"');
  });

  it("includes the concurrency chart region", () => {
    expect(renderDashboardPage()).toContain('aria-label="Concurrency time series"');
  });

  it("includes the running duration list region", () => {
    expect(renderDashboardPage()).toContain('aria-label="Running durations"');
  });

  it("loads local stylesheet and script with no CDN host", () => {
    const html = renderDashboardPage();
    expect(html).toContain('href="/assets/dashboard.css"');
    expect(html).toContain('src="/assets/dashboard.js"');
    expect(html).not.toMatch(/https?:\/\//);
  });
});

describe("renderDashboardPage unhappy path", () => {
  it("includes empty-state text for a blank metrics database", () => {
    expect(renderDashboardPage()).toContain(DASHBOARD_EMPTY_STATE);
  });

  it("includes a visible reconnect message for stream errors", () => {
    expect(renderDashboardPage()).toContain(DASHBOARD_RECONNECT_MESSAGE);
  });

  it("treats a zeroed snapshot as empty", () => {
    expect(isEmptySnapshot(emptySnapshot())).toBe(true);
  });

  it("treats idle concurrency buckets as empty when no tokens exist", () => {
    const snapshot = emptySnapshot();
    expect(snapshot.concurrency_series[0]?.running_count).toBe(0);
    expect(isEmptySnapshot(snapshot)).toBe(true);
  });
});

describe("renderDashboardPage safeguarding", () => {
  it("accepts only the IPv4 loopback host", () => {
    expect(isLoopbackDashboardHost("127.0.0.1")).toBe(true);
    expect(isLoopbackDashboardHost("localhost")).toBe(false);
    expect(isLoopbackDashboardHost("0.0.0.0")).toBe(false);
  });

  it("never includes prompt or code body fields in the HTML shell", () => {
    const html = renderDashboardPage().toLowerCase();
    expect(html).not.toContain("prompt");
    expect(html).not.toContain("code body");
  });

  it("escapes markup in metric labels", () => {
    expect(escapeDashboardText("<script>alert(1)</script>")).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
  });
});

describe("dashboard browser assets", () => {
  it("subscribes to snapshot fallback and metrics events", async () => {
    const script = await readFile(join(assetDir, "dashboard.js"), "utf8");
    expect(script).toContain("/api/snapshot");
    expect(script).toContain("/api/events");
    expect(script).toContain("EventSource");
    expect(script).toContain("metrics");
  });

  it("ticks live durations and shows the reconnect message", async () => {
    const script = await readFile(join(assetDir, "dashboard.js"), "utf8");
    expect(script).toContain("live_duration_ms");
    expect(script).toContain("started_at");
    expect(script).toContain(DASHBOARD_RECONNECT_MESSAGE);
  });

  it("renders per-agent, thinking, MCP, and skill token fields", async () => {
    const script = await readFile(join(assetDir, "dashboard.js"), "utf8");
    expect(script).toContain("by_adapter");
    expect(script).toContain("reasoning_exact");
    expect(script).toContain("mcp_in");
    expect(script).toContain("skill_estimated");
  });

  it("keeps prompt and code text out of the browser script", async () => {
    const script = (
      await readFile(join(assetDir, "dashboard.js"), "utf8")
    ).toLowerCase();
    expect(script).not.toContain("prompt");
    expect(script).not.toContain("innerhtml");
  });

  it("uses a local stylesheet with no remote font or CDN import", async () => {
    const css = await readFile(join(assetDir, "dashboard.css"), "utf8");
    expect(css).toContain("--color-bg");
    expect(css).not.toMatch(/https?:\/\//);
    expect(css).not.toContain("@import");
  });
});

describe("dashboard page HTTP routes", () => {
  it("serves the dashboard HTML from 127.0.0.1", async () => {
    const client = await openTemp();
    const server = await startTemp(client);
    const response = await fetch(`http://127.0.0.1:${String(server.port)}/`);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(html).toContain('aria-label="Live subagent count"');
    expect(html).toContain('aria-label="Token breakdown"');
    client.close();
  });

  it("serves local CSS and JavaScript assets", async () => {
    const client = await openTemp();
    const server = await startTemp(client);
    const css = await fetch(
      `http://127.0.0.1:${String(server.port)}/assets/dashboard.css`,
    );
    const script = await fetch(
      `http://127.0.0.1:${String(server.port)}/assets/dashboard.js`,
    );
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    expect(script.status).toBe(200);
    expect(script.headers.get("content-type")).toContain("javascript");
    client.close();
  });

  it("returns HTTP 500 when GET / cannot read the snapshot", async () => {
    const client = await openTemp();
    const server = await startTemp(client, () => Promise.reject(new Error("query")));
    const response = await fetch(`http://127.0.0.1:${String(server.port)}/`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "snapshot_failed" });
    client.close();
  });
});
