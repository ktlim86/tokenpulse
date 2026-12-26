import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "@libsql/client";

const MIGRATION_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../migrations/0001_init.sql",
);

/** Locked v0.1 init migration SQL loaded from `migrations/0001_init.sql`. */
export const INIT_MIGRATION_SQL = readFileSync(MIGRATION_PATH, "utf8");

/** Column lists required by the locked schema, keyed by table name. */
export const REQUIRED_TABLE_COLUMNS: Record<string, string[]> = {
  sessions: [
    "session_id",
    "adapter_id",
    "host_kind",
    "workspace_root",
    "started_at",
    "ended_at",
    "model_id",
  ],
  agent_runs: [
    "run_id",
    "session_id",
    "parent_run_id",
    "adapter_id",
    "agent_role",
    "agent_type",
    "status",
    "started_at",
    "ended_at",
    "duration_ms",
  ],
  token_usage: [
    "usage_id",
    "session_id",
    "run_id",
    "adapter_id",
    "source_channel",
    "observed_at",
    "model_id",
    "input_tokens",
    "output_tokens",
    "reasoning_tokens",
    "cache_read_tokens",
    "cache_creation_tokens",
    "reasoning_source",
    "est_input_tokens",
    "est_output_tokens",
    "est_skill_tokens",
    "skill_name",
    "request_id",
  ],
  mcp_calls: [
    "call_id",
    "session_id",
    "run_id",
    "adapter_id",
    "observed_at",
    "mcp_server_name",
    "mcp_tool_name",
    "tokens_in",
    "tokens_out",
    "schema_overhead_tokens",
    "tokens_source",
    "duration_ms",
    "outcome",
  ],
  skill_usages: [
    "skill_usage_id",
    "session_id",
    "run_id",
    "adapter_id",
    "observed_at",
    "skill_name",
    "trigger",
    "est_skill_tokens",
    "skill_source",
  ],
};

/** Index names required by the locked schema. */
export const REQUIRED_INDEXES = [
  "idx_sessions_adapter_started",
  "idx_agent_runs_session_status",
  "idx_agent_runs_parent",
  "idx_token_usage_session_time",
  "idx_token_usage_run",
  "idx_mcp_calls_session_time",
  "idx_skill_usages_session_time",
  "idx_token_usage_request",
] as const;

/** Substrings that must never appear in stored schema SQL. */
export const FORBIDDEN_SCHEMA_TOKENS = [
  "prompt",
  "cookie",
  "credential",
  "oauth",
  "password",
  "secret",
  "authorization",
] as const;

/** Split a migration script into executable SQL statements. */
export function splitSqlStatements(sql: string): string[] {
  return sql
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Return column names for one table, or an empty list when the table is absent. */
export async function listTableColumns(
  client: Client,
  table: string,
): Promise<string[]> {
  const result = await client.execute(`PRAGMA table_info(${quoteIdent(table)})`);
  return result.rows.map((row) => sqlText(row["name"]));
}

/** Return concatenated CREATE SQL for tables and indexes. */
export async function listSchemaSql(client: Client): Promise<string> {
  const result = await client.execute(
    "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL",
  );
  return result.rows.map((row) => sqlText(row["sql"])).join("\n");
}

function sqlText(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("unexpected_sql_value");
  }
  return value;
}

/** Apply init SQL in one transaction so a failure leaves the previous schema intact. */
export async function applyInitMigration(
  client: Client,
  sql: string = INIT_MIGRATION_SQL,
): Promise<void> {
  const statements = splitSqlStatements(sql);
  await client.batch(statements, "write");
}

function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error("invalid_table_name");
  }
  return name;
}
