import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listTableColumns } from "../../src/storage/schema.js";
import { StorageConfigError, openStorage } from "../../src/storage/client.js";

const tempDirs: string[] = [];

async function tempDbPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-client-"));
  tempDirs.push(dir);
  return join(dir, "metrics.db");
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

describe("openStorage local file", () => {
  it("opens a local SQLite file and applies the metrics schema", async () => {
    const sqlitePath = await tempDbPath();
    const client = await openStorage({
      sqlitePath,
      tursoEnabled: false,
    });
    expect(await listTableColumns(client, "sessions")).toContain("session_id");
    expect(await listTableColumns(client, "agent_runs")).toContain("run_id");
    client.close();
  });

  it("rejects an agent_runs insert when the parent session is missing", async () => {
    const sqlitePath = await tempDbPath();
    const client = await openStorage({
      sqlitePath,
      tursoEnabled: false,
    });
    await expect(
      client.execute({
        sql: `INSERT INTO agent_runs (
          run_id, session_id, adapter_id, agent_role, status, started_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          "run-1",
          "missing-session",
          "grok-build",
          "parent",
          "running",
          "2026-12-26T00:00:00Z",
        ],
      }),
    ).rejects.toThrow();
    client.close();
  });
});

describe("openStorage Turso", () => {
  it("applies the same schema through @libsql/client when Turso is enabled", async () => {
    const sqlitePath = await tempDbPath();
    const client = await openStorage({
      sqlitePath,
      tursoEnabled: true,
      dbUrl: `file:${sqlitePath}`,
    });
    expect(await listTableColumns(client, "token_usage")).toContain("usage_id");
    expect(await listTableColumns(client, "mcp_calls")).toContain("call_id");
    client.close();
  });

  it("fails startup with a named config error when Turso is enabled without a URL", async () => {
    const sqlitePath = await tempDbPath();
    await expect(
      openStorage({
        sqlitePath,
        tursoEnabled: true,
      }),
    ).rejects.toBeInstanceOf(StorageConfigError);
    await expect(
      openStorage({
        sqlitePath,
        tursoEnabled: true,
      }),
    ).rejects.toMatchObject({ code: "turso_url_required" });
  });

  it("fails startup when a remote Turso URL has no auth token", async () => {
    const sqlitePath = await tempDbPath();
    await expect(
      openStorage({
        sqlitePath,
        tursoEnabled: true,
        dbUrl: "libsql://example.turso.io",
      }),
    ).rejects.toMatchObject({ code: "turso_auth_token_required" });
  });
});
