import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "@libsql/client";
import type { NormalizedEvent } from "../../src/adapters/types.js";
import { openStorage } from "../../src/storage/client.js";
import {
  readLocalTotals,
  readRemoteStatus,
  writeLocalAndSync,
  type RemoteWriter,
} from "../../src/storage/sync.js";

const syncDirs: string[] = [];

async function openSyncDb(): Promise<Client> {
  const dir = await mkdtemp(join(tmpdir(), "tp-sync-"));
  syncDirs.push(dir);
  const client = await openStorage({
    sqlitePath: join(dir, "sync.db"),
    tursoEnabled: false,
  });
  return client;
}

afterEach(async () => {
  await Promise.all(
    syncDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })),
  );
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
    request_id: "req-sync",
    input_tokens: 8,
    output_tokens: 3,
  };
}

function timeoutRemote(): RemoteWriter {
  return {
    syncEvents() {
      return Promise.reject(new Error("turso_timeout"));
    },
  };
}

describe("writeLocalAndSync happy path", () => {
  it("keeps local SQLite writes and marks remote_status degraded on Turso timeout", async () => {
    const local = await openSyncDb();
    const result = await writeLocalAndSync(local, timeoutRemote(), [tokenEvent()]);
    expect(result.accepted).toBe(1);
    expect(result.remote_status).toBe("degraded");
    expect(await readRemoteStatus(local)).toBe("degraded");
    const rows = await local.execute("SELECT COUNT(*) AS n FROM token_usage");
    expect(rows.rows[0]?.["n"]).toBe(1);
    local.close();
  });
});

describe("writeLocalAndSync unhappy path", () => {
  it("returns a visible error when the local write fails", async () => {
    const local = await openSyncDb();
    local.close();
    const result = await writeLocalAndSync(local, timeoutRemote(), [tokenEvent()]);
    expect(result.error).toBe("storage_write_failed");
    expect(result.accepted).toBe(0);
  });
});

describe("writeLocalAndSync safeguarding", () => {
  it("still serves local totals while Turso is degraded", async () => {
    const local = await openSyncDb();
    await writeLocalAndSync(local, timeoutRemote(), [tokenEvent()]);
    const totals = await readLocalTotals(local);
    expect(totals.input).toBe(8);
    expect(totals.output).toBe(3);
    expect(await readRemoteStatus(local)).toBe("degraded");
    local.close();
  });

  it("marks remote_status ok after a successful remote sync", async () => {
    const local = await openSyncDb();
    const remote: RemoteWriter = {
      syncEvents() {
        return Promise.resolve();
      },
    };
    const result = await writeLocalAndSync(local, remote, [tokenEvent()]);
    expect(result.remote_status).toBe("ok");
    expect(await readRemoteStatus(local)).toBe("ok");
    local.close();
  });
});
