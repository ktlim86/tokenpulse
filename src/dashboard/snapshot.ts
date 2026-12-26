import type { Client } from "@libsql/client";
import {
  concurrencySeries,
  liveDurationMs,
  liveSubagentCount,
  type ConcurrencyBucket,
} from "../runs/subagents.js";
import { readRemoteStatus, type RemoteStatus } from "../storage/sync.js";

export type TokenBreakdown = {
  input: number;
  output: number;
  reasoning_exact: number;
  reasoning_estimated: number;
  mcp_in: number;
  mcp_out: number;
  mcp_schema: number;
  skill_estimated: number;
};

export type RunningRun = {
  run_id: string;
  adapter_id: string;
  agent_type: string | null;
  started_at: string;
  live_duration_ms: number;
};

export type AdapterBreakdown = TokenBreakdown & { adapter_id: string };

export type MetricsSnapshot = {
  generated_at: string;
  remote_status: RemoteStatus;
  live_subagent_count: number;
  running_runs: RunningRun[];
  concurrency_series: ConcurrencyBucket[];
  tokens: TokenBreakdown;
  by_adapter: AdapterBreakdown[];
};

const SERIES_WINDOW_MS = 60_000;

/** Build the locked dashboard snapshot from stored metrics only. */
export async function readMetricsSnapshot(
  client: Client,
  nowIso: string,
  sessionId?: string,
): Promise<MetricsSnapshot> {
  const tokens = await readTokenBreakdown(client, sessionId);
  return {
    generated_at: nowIso,
    remote_status: await readRemoteStatus(client),
    live_subagent_count: await liveSubagentCount(client),
    running_runs: await readRunningRuns(client, nowIso, sessionId),
    concurrency_series: await concurrencySeries(
      client,
      new Date(Date.parse(nowIso) - SERIES_WINDOW_MS).toISOString(),
      nowIso,
    ),
    tokens,
    by_adapter: await readAdapterBreakdowns(client, sessionId),
  };
}

async function readTokenBreakdown(
  client: Client,
  sessionId: string | undefined,
  adapterId?: string,
): Promise<TokenBreakdown> {
  const usage = await sumUsage(client, sessionId, adapterId);
  const mcp = await sumMcp(client, sessionId, adapterId);
  const skill = await sumSkill(client, sessionId, adapterId);
  return { ...usage, ...mcp, skill_estimated: skill };
}

async function sumUsage(
  client: Client,
  sessionId: string | undefined,
  adapterId?: string,
): Promise<
  Pick<TokenBreakdown, "input" | "output" | "reasoning_exact" | "reasoning_estimated">
> {
  const filter = metricFilter(sessionId, adapterId);
  const result = await client.execute({
    sql: `SELECT COALESCE(SUM(input_tokens), 0) AS input_tokens,
                 COALESCE(SUM(output_tokens), 0) AS output_tokens,
                 COALESCE(SUM(CASE WHEN reasoning_source = 'exact' THEN reasoning_tokens ELSE 0 END), 0) AS reasoning_exact
          FROM token_usage ${filter.sql}`,
    args: filter.args,
  });
  return {
    input: asCount(result.rows[0]?.["input_tokens"]),
    output: asCount(result.rows[0]?.["output_tokens"]),
    reasoning_exact: asCount(result.rows[0]?.["reasoning_exact"]),
    reasoning_estimated: 0,
  };
}

async function sumMcp(
  client: Client,
  sessionId: string | undefined,
  adapterId?: string,
): Promise<Pick<TokenBreakdown, "mcp_in" | "mcp_out" | "mcp_schema">> {
  const filter = metricFilter(sessionId, adapterId);
  const result = await client.execute({
    sql: `SELECT COALESCE(SUM(tokens_in), 0) AS mcp_in,
                 COALESCE(SUM(tokens_out), 0) AS mcp_out,
                 COALESCE(SUM(schema_overhead_tokens), 0) AS mcp_schema
          FROM mcp_calls ${filter.sql}`,
    args: filter.args,
  });
  return {
    mcp_in: asCount(result.rows[0]?.["mcp_in"]),
    mcp_out: asCount(result.rows[0]?.["mcp_out"]),
    mcp_schema: asCount(result.rows[0]?.["mcp_schema"]),
  };
}

async function sumSkill(
  client: Client,
  sessionId: string | undefined,
  adapterId?: string,
): Promise<number> {
  const filter = metricFilter(sessionId, adapterId);
  const result = await client.execute({
    sql: `SELECT COALESCE(SUM(est_skill_tokens), 0) AS skill_estimated
          FROM skill_usages ${filter.sql}`,
    args: filter.args,
  });
  return asCount(result.rows[0]?.["skill_estimated"]);
}

async function readRunningRuns(
  client: Client,
  nowIso: string,
  sessionId: string | undefined,
): Promise<RunningRun[]> {
  const result = await client.execute({
    sql: `SELECT run_id, adapter_id, agent_type, started_at
          FROM agent_runs
          WHERE status = 'running' ${sessionAnd(sessionId)}
          ORDER BY started_at`,
    args: sessionArgs(sessionId),
  });
  const rows: RunningRun[] = [];
  for (const row of result.rows) {
    const parsed = await toRunningRun(client, row, nowIso);
    if (parsed !== undefined) {
      rows.push(parsed);
    }
  }
  return rows;
}

async function toRunningRun(
  client: Client,
  row: Record<string, unknown>,
  nowIso: string,
): Promise<RunningRun | undefined> {
  const runId = row["run_id"];
  const adapterId = row["adapter_id"];
  const startedAt = row["started_at"];
  if (
    typeof runId !== "string" ||
    typeof adapterId !== "string" ||
    typeof startedAt !== "string"
  ) {
    return undefined;
  }
  return {
    run_id: runId,
    adapter_id: adapterId,
    agent_type: typeof row["agent_type"] === "string" ? row["agent_type"] : null,
    started_at: startedAt,
    live_duration_ms: (await liveDurationMs(client, runId, nowIso)) ?? 0,
  };
}

async function readAdapterBreakdowns(
  client: Client,
  sessionId: string | undefined,
): Promise<AdapterBreakdown[]> {
  const filter = metricFilter(sessionId, undefined);
  const result = await client.execute({
    sql: `SELECT DISTINCT adapter_id FROM sessions ${filter.sql} ORDER BY adapter_id`,
    args: filter.args,
  });
  const rows: AdapterBreakdown[] = [];
  for (const row of result.rows) {
    const adapterId = row["adapter_id"];
    if (typeof adapterId === "string") {
      rows.push({
        adapter_id: adapterId,
        ...(await readTokenBreakdown(client, sessionId, adapterId)),
      });
    }
  }
  return rows;
}

function metricFilter(
  sessionId: string | undefined,
  adapterId: string | undefined,
): { sql: string; args: string[] } {
  const clauses: string[] = [];
  const args: string[] = [];
  if (sessionId !== undefined) {
    clauses.push("session_id = ?");
    args.push(sessionId);
  }
  if (adapterId !== undefined) {
    clauses.push("adapter_id = ?");
    args.push(adapterId);
  }
  return {
    sql: clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`,
    args,
  };
}

function sessionAnd(sessionId: string | undefined): string {
  return sessionId === undefined ? "" : "AND session_id = ?";
}

function sessionArgs(sessionId: string | undefined): string[] {
  return sessionId === undefined ? [] : [sessionId];
}

function asCount(value: unknown): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}
