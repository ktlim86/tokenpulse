import type { Client } from "@libsql/client";
import type { NormalizedEvent } from "../adapters/types.js";
import { applyEvents, type ApplyResult } from "../ingest/apply.js";

export type RemoteStatus = "ok" | "degraded";

export type RemoteWriter = {
  syncEvents(events: NormalizedEvent[]): Promise<void>;
};

export type SyncWriteResult = ApplyResult & { remote_status: RemoteStatus };

export type LocalTotals = {
  input: number;
  output: number;
};

const STATUS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS storage_status (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
)`;

/** Write locally first, then sync remotely without blocking local readers. */
export async function writeLocalAndSync(
  local: Client,
  remote: RemoteWriter | undefined,
  events: NormalizedEvent[],
): Promise<SyncWriteResult> {
  const applied = await applyEvents(local, events);
  if (applied.error !== undefined) {
    return { ...applied, remote_status: await safeRemoteStatus(local) };
  }
  const remoteStatus = await syncRemote(remote, events);
  await writeRemoteStatus(local, remoteStatus);
  return { ...applied, remote_status: remoteStatus };
}

/** Read the last stored remote sync status. */
export async function readRemoteStatus(client: Client): Promise<RemoteStatus> {
  await client.execute(STATUS_TABLE_SQL);
  const result = await client.execute(
    "SELECT value FROM storage_status WHERE key = ?",
    ["remote_status"],
  );
  return result.rows[0]?.["value"] === "degraded" ? "degraded" : "ok";
}

/** Sum local token totals from SQLite even when Turso is degraded. */
export async function readLocalTotals(client: Client): Promise<LocalTotals> {
  const result = await client.execute(
    `SELECT COALESCE(SUM(input_tokens), 0) AS input_tokens,
            COALESCE(SUM(output_tokens), 0) AS output_tokens
     FROM token_usage`,
  );
  return {
    input: asCount(result.rows[0]?.["input_tokens"]),
    output: asCount(result.rows[0]?.["output_tokens"]),
  };
}

async function syncRemote(
  remote: RemoteWriter | undefined,
  events: NormalizedEvent[],
): Promise<RemoteStatus> {
  if (remote === undefined) {
    return "ok";
  }
  try {
    await remote.syncEvents(events);
    return "ok";
  } catch {
    return "degraded";
  }
}

async function writeRemoteStatus(client: Client, status: RemoteStatus): Promise<void> {
  await client.execute(STATUS_TABLE_SQL);
  await client.execute({
    sql: `INSERT INTO storage_status (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    args: ["remote_status", status],
  });
}

async function safeRemoteStatus(client: Client): Promise<RemoteStatus> {
  try {
    return await readRemoteStatus(client);
  } catch {
    return "degraded";
  }
}

function asCount(value: unknown): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}
