import type { Client } from "@libsql/client";
import type { AdapterId } from "../adapters/types.js";

export type SubagentStart = {
  session_id: string;
  run_id: string;
  adapter_id: AdapterId;
  started_at: string;
  agent_type?: string;
};

export type SubagentStop = {
  session_id: string;
  run_id: string;
  adapter_id: AdapterId;
  ended_at: string;
};

export type SubagentHistoryRow = {
  run_id: string;
  session_id: string;
  status: string;
  started_at: string;
  ended_at: string | null;
  duration_ms: number | null;
};

export type ConcurrencyBucket = {
  bucket_start: string;
  running_count: number;
};

const BUCKET_MS = 5000;

/** Insert a running subagent row and leave an existing run_id unchanged. */
export async function recordSubagentStart(
  client: Client,
  start: SubagentStart,
): Promise<void> {
  await ensureSession(client, start.session_id, start.adapter_id, start.started_at);
  await client.execute({
    sql: `INSERT INTO agent_runs (
      run_id, session_id, parent_run_id, adapter_id, agent_role, agent_type,
      status, started_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(run_id) DO NOTHING`,
    args: [
      start.run_id,
      start.session_id,
      start.session_id,
      start.adapter_id,
      "subagent",
      start.agent_type ?? null,
      "running",
      start.started_at,
    ],
  });
}

/** Complete a running subagent, or record an orphaned stop with no start. */
export async function recordSubagentStop(
  client: Client,
  stop: SubagentStop,
): Promise<void> {
  await ensureSession(client, stop.session_id, stop.adapter_id, stop.ended_at);
  const existing = await readRun(client, stop.run_id);
  if (existing === undefined) {
    await insertOrphan(client, stop);
    return;
  }
  if (existing.status !== "running") {
    return;
  }
  await client.execute({
    sql: `UPDATE agent_runs
      SET status = ?, ended_at = ?, duration_ms = ?
      WHERE run_id = ? AND status = ?`,
    args: [
      "completed",
      stop.ended_at,
      durationBetween(existing.started_at, stop.ended_at),
      stop.run_id,
      "running",
    ],
  });
}

/** Count subagent rows whose status is running. */
export async function liveSubagentCount(client: Client): Promise<number> {
  const result = await client.execute(
    "SELECT COUNT(*) AS n FROM agent_runs WHERE agent_role = ? AND status = ?",
    ["subagent", "running"],
  );
  return asCount(result.rows[0]?.["n"]);
}

/** Compute live duration at read time. Running rows keep duration_ms NULL. */
export async function liveDurationMs(
  client: Client,
  runId: string,
  nowIso: string,
): Promise<number | null> {
  const run = await readRun(client, runId);
  if (run === undefined) {
    return null;
  }
  if (run.status === "running") {
    return durationBetween(run.started_at, nowIso);
  }
  return run.duration_ms;
}

/** Return stored subagent history, including orphaned stops. */
export async function listSubagentHistory(
  client: Client,
): Promise<SubagentHistoryRow[]> {
  const result = await client.execute(
    `SELECT run_id, session_id, status, started_at, ended_at, duration_ms
     FROM agent_runs WHERE agent_role = ? ORDER BY started_at`,
    ["subagent"],
  );
  return result.rows.map(toHistoryRow).filter((row) => row !== undefined);
}

/** Bucket live subagent counts in 5-second windows. */
export async function concurrencySeries(
  client: Client,
  fromIso: string,
  toIso: string,
): Promise<ConcurrencyBucket[]> {
  const history = await listSubagentHistory(client);
  const startMs = Date.parse(fromIso);
  const endMs = Date.parse(toIso);
  const buckets: ConcurrencyBucket[] = [];
  for (let cursor = startMs; cursor < endMs; cursor += BUCKET_MS) {
    buckets.push({
      bucket_start: new Date(cursor).toISOString(),
      running_count: countRunningAt(history, cursor, cursor + BUCKET_MS),
    });
  }
  return buckets;
}

async function ensureSession(
  client: Client,
  sessionId: string,
  adapterId: AdapterId,
  startedAt: string,
): Promise<void> {
  await client.execute({
    sql: `INSERT INTO sessions (
      session_id, adapter_id, host_kind, started_at
    ) VALUES (?, ?, ?, ?)
    ON CONFLICT(session_id) DO NOTHING`,
    args: [sessionId, adapterId, "cli", startedAt],
  });
}

async function insertOrphan(client: Client, stop: SubagentStop): Promise<void> {
  await client.execute({
    sql: `INSERT INTO agent_runs (
      run_id, session_id, parent_run_id, adapter_id, agent_role, status,
      started_at, ended_at, duration_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      stop.run_id,
      stop.session_id,
      stop.session_id,
      stop.adapter_id,
      "subagent",
      "orphaned",
      stop.ended_at,
      stop.ended_at,
      0,
    ],
  });
}

async function readRun(
  client: Client,
  runId: string,
): Promise<
  { status: string; started_at: string; duration_ms: number | null } | undefined
> {
  const result = await client.execute(
    "SELECT status, started_at, duration_ms FROM agent_runs WHERE run_id = ?",
    [runId],
  );
  const row = result.rows[0];
  if (row === undefined) {
    return undefined;
  }
  const status = row["status"];
  const startedAt = row["started_at"];
  if (typeof status !== "string" || typeof startedAt !== "string") {
    return undefined;
  }
  return {
    status,
    started_at: startedAt,
    duration_ms: asNullableNumber(row["duration_ms"]),
  };
}

function toHistoryRow(row: Record<string, unknown>): SubagentHistoryRow | undefined {
  const runId = row["run_id"];
  const sessionId = row["session_id"];
  const status = row["status"];
  const startedAt = row["started_at"];
  if (
    typeof runId !== "string" ||
    typeof sessionId !== "string" ||
    typeof status !== "string" ||
    typeof startedAt !== "string"
  ) {
    return undefined;
  }
  return {
    run_id: runId,
    session_id: sessionId,
    status,
    started_at: startedAt,
    ended_at: typeof row["ended_at"] === "string" ? row["ended_at"] : null,
    duration_ms: asNullableNumber(row["duration_ms"]),
  };
}

function countRunningAt(
  history: SubagentHistoryRow[],
  bucketStart: number,
  bucketEnd: number,
): number {
  return history.filter((row) => overlapsBucket(row, bucketStart, bucketEnd)).length;
}

function overlapsBucket(
  row: SubagentHistoryRow,
  bucketStart: number,
  bucketEnd: number,
): boolean {
  if (row.status === "orphaned") {
    return false;
  }
  const started = Date.parse(row.started_at);
  const ended =
    row.ended_at === null ? Number.POSITIVE_INFINITY : Date.parse(row.ended_at);
  return started < bucketEnd && ended > bucketStart;
}

function durationBetween(startedAt: string, endedAt: string): number {
  return Math.max(0, Date.parse(endedAt) - Date.parse(startedAt));
}

function asCount(value: unknown): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === "number" ? value : Number(value);
}
