import type { Client } from "@libsql/client";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readMetricsSnapshot } from "../dashboard/snapshot.js";

export type McpToolResult = Record<string, unknown>;

const cloudRunSchema = z
  .object({
    session_id: z.string().min(1),
    run_id: z.string().min(1),
    host_kind: z.literal("cloud-vm"),
    started_at: z.string().min(1),
    ended_at: z.string().min(1).optional(),
    status: z.enum(["running", "completed", "failed"]),
    input_tokens: z.number().int().nonnegative().optional(),
    output_tokens: z.number().int().nonnegative().optional(),
    reasoning_tokens: z.number().int().nonnegative().optional(),
  })
  .strict();

const querySchema = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    adapter_id: z.string().min(1).optional(),
    group_by: z.enum(["adapter", "session", "skill", "mcp_tool"]),
  })
  .strict();

/** Dispatch one TokenPulse MCP tool and return a metrics-only object. */
export async function handleMcpTool(
  client: Client,
  name: string,
  args: unknown,
): Promise<McpToolResult> {
  if (name === "tokenpulse_live_snapshot") {
    return liveSnapshot(client, args);
  }
  if (name === "tokenpulse_query_usage") {
    return queryUsage(client, args);
  }
  if (name === "tokenpulse_log_cloud_run") {
    return logCloudRun(client, args);
  }
  return { error: "unknown_tool" };
}

/** Register the three TokenPulse MCP tools on a stdio server. */
export function createTokenpulseMcpServer(client: Client): McpServer {
  const server = new McpServer({ name: "tokenpulse", version: "0.1.0" });
  registerSnapshotTool(server, client);
  registerQueryTool(server, client);
  registerCloudRunTool(server, client);
  return server;
}

/** Start the TokenPulse MCP server on stdio with no network listener. */
export async function startMcpStdio(client: Client): Promise<McpServer> {
  const server = createTokenpulseMcpServer(client);
  await server.connect(new StdioServerTransport());
  return server;
}

function registerSnapshotTool(server: McpServer, client: Client): void {
  server.registerTool(
    "tokenpulse_live_snapshot",
    { description: "Return the locked live metrics snapshot." },
    async (args) =>
      jsonResult(await handleMcpTool(client, "tokenpulse_live_snapshot", args)),
  );
}

function registerQueryTool(server: McpServer, client: Client): void {
  server.registerTool(
    "tokenpulse_query_usage",
    {
      description: "Query historical metrics-only usage.",
      inputSchema: querySchema,
    },
    async (args) =>
      jsonResult(await handleMcpTool(client, "tokenpulse_query_usage", args)),
  );
}

function registerCloudRunTool(server: McpServer, client: Client): void {
  server.registerTool(
    "tokenpulse_log_cloud_run",
    {
      description: "Upsert one outer Cloud Agent run by run_id.",
      inputSchema: cloudRunSchema,
    },
    async (args) =>
      jsonResult(await handleMcpTool(client, "tokenpulse_log_cloud_run", args)),
  );
}

function jsonResult(payload: McpToolResult): {
  content: Array<{ type: "text"; text: string }>;
} {
  return { content: [{ type: "text", text: JSON.stringify(payload) }] };
}

async function liveSnapshot(client: Client, args: unknown): Promise<McpToolResult> {
  try {
    const sessionId = readSessionId(args);
    return await readMetricsSnapshot(client, new Date().toISOString(), sessionId);
  } catch {
    return { error: "snapshot_failed" };
  }
}

async function queryUsage(client: Client, args: unknown): Promise<McpToolResult> {
  const parsed = querySchema.safeParse(args);
  if (!parsed.success || !validRange(parsed.data.from, parsed.data.to)) {
    return { error: "invalid_range" };
  }
  return { rows: await queryRows(client, parsed.data) };
}

async function logCloudRun(client: Client, args: unknown): Promise<McpToolResult> {
  const parsed = cloudRunSchema.safeParse(args);
  if (!parsed.success || !isIsoTimestamp(parsed.data.started_at)) {
    return { error: "invalid_cloud_run" };
  }
  await upsertCloudRun(client, parsed.data);
  return { accepted: true, run_id: parsed.data.run_id };
}

async function upsertCloudRun(
  client: Client,
  run: z.infer<typeof cloudRunSchema>,
): Promise<void> {
  await client.execute({
    sql: `INSERT INTO sessions (session_id, adapter_id, host_kind, started_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(session_id) DO UPDATE SET host_kind = excluded.host_kind`,
    args: [run.session_id, "grok-build", run.host_kind, run.started_at],
  });
  await client.execute({
    sql: `INSERT INTO agent_runs (
            run_id, session_id, adapter_id, agent_role, status, started_at, ended_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(run_id) DO UPDATE SET
            status = excluded.status,
            ended_at = excluded.ended_at`,
    args: [
      run.run_id,
      run.session_id,
      "grok-build",
      "parent",
      run.status,
      run.started_at,
      run.ended_at ?? null,
    ],
  });
  await upsertCloudTokens(client, run);
}

async function upsertCloudTokens(
  client: Client,
  run: z.infer<typeof cloudRunSchema>,
): Promise<void> {
  if (
    run.input_tokens === undefined &&
    run.output_tokens === undefined &&
    run.reasoning_tokens === undefined
  ) {
    return;
  }
  await client.execute({
    sql: `INSERT INTO token_usage (
            usage_id, session_id, run_id, adapter_id, source_channel, observed_at,
            input_tokens, output_tokens, reasoning_tokens, reasoning_source
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(usage_id) DO UPDATE SET
            input_tokens = excluded.input_tokens,
            output_tokens = excluded.output_tokens,
            reasoning_tokens = excluded.reasoning_tokens`,
    args: [
      `cloud:${run.run_id}`,
      run.session_id,
      run.run_id,
      "grok-build",
      "mcp-log",
      run.started_at,
      run.input_tokens ?? null,
      run.output_tokens ?? null,
      run.reasoning_tokens ?? null,
      run.reasoning_tokens === undefined ? "estimated" : "exact",
    ],
  });
}

async function queryRows(
  client: Client,
  query: z.infer<typeof querySchema>,
): Promise<McpToolResult[]> {
  const result = await client.execute({
    sql: groupSql(query.group_by),
    args: [query.from, query.to, query.adapter_id ?? "", query.adapter_id ?? ""],
  });
  return result.rows.map(toUsageRow);
}

function groupSql(groupBy: z.infer<typeof querySchema>["group_by"]): string {
  if (groupBy === "skill") {
    return skillSql();
  }
  if (groupBy === "mcp_tool") {
    return mcpSql();
  }
  const key = groupBy === "session" ? "session_id" : "adapter_id";
  return `SELECT ${key} AS key,
                 COALESCE(SUM(input_tokens), 0) AS input_tokens,
                 COALESCE(SUM(output_tokens), 0) AS output_tokens,
                 COALESCE(SUM(reasoning_tokens), 0) AS reasoning_tokens,
                 0 AS mcp_tokens_in,
                 0 AS mcp_tokens_out,
                 0 AS skill_tokens
          FROM token_usage
          WHERE observed_at >= ? AND observed_at <= ?
            AND (? = '' OR adapter_id = ?)
          GROUP BY ${key}
          ORDER BY key`;
}

function skillSql(): string {
  return `SELECT skill_name AS key,
                 0 AS input_tokens, 0 AS output_tokens, 0 AS reasoning_tokens,
                 0 AS mcp_tokens_in, 0 AS mcp_tokens_out,
                 COALESCE(SUM(est_skill_tokens), 0) AS skill_tokens
          FROM skill_usages
          WHERE observed_at >= ? AND observed_at <= ?
            AND (? = '' OR adapter_id = ?)
          GROUP BY skill_name
          ORDER BY key`;
}

function mcpSql(): string {
  return `SELECT COALESCE(mcp_tool_name, '') AS key,
                 0 AS input_tokens, 0 AS output_tokens, 0 AS reasoning_tokens,
                 COALESCE(SUM(tokens_in), 0) AS mcp_tokens_in,
                 COALESCE(SUM(tokens_out), 0) AS mcp_tokens_out,
                 0 AS skill_tokens
          FROM mcp_calls
          WHERE observed_at >= ? AND observed_at <= ?
            AND (? = '' OR adapter_id = ?)
          GROUP BY mcp_tool_name
          ORDER BY key`;
}

function toUsageRow(row: Record<string, unknown>): McpToolResult {
  return {
    key: typeof row["key"] === "string" ? row["key"] : "",
    input_tokens: asCount(row["input_tokens"]),
    output_tokens: asCount(row["output_tokens"]),
    reasoning_tokens: asCount(row["reasoning_tokens"]),
    mcp_tokens_in: asCount(row["mcp_tokens_in"]),
    mcp_tokens_out: asCount(row["mcp_tokens_out"]),
    skill_tokens: asCount(row["skill_tokens"]),
  };
}

function validRange(from: string, to: string): boolean {
  return (
    isIsoTimestamp(from) && isIsoTimestamp(to) && Date.parse(from) <= Date.parse(to)
  );
}

function isIsoTimestamp(value: string): boolean {
  return value.includes("T") && !Number.isNaN(Date.parse(value));
}

function readSessionId(args: unknown): string | undefined {
  if (typeof args !== "object" || args === null || !("session_id" in args)) {
    return undefined;
  }
  return typeof args.session_id === "string" ? args.session_id : undefined;
}

function asCount(value: unknown): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}
