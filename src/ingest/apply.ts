import { createHash } from "node:crypto";
import type { Client, InValue, Transaction } from "@libsql/client";
import { isNormalizedEvent, type NormalizedEvent } from "../adapters/types.js";
import { redactForStorage } from "../privacy/redact.js";
import { normalizeTokenFields } from "../tokens/normalize.js";

export type ApplyResult = {
  accepted: number;
  rejected: number;
  error?: string;
};

type SqlStatement = { sql: string; args: InValue[] };

/** Apply normalized events idempotently after metrics-only redaction. */
export async function applyEvents(
  client: Client,
  events: unknown[],
): Promise<ApplyResult> {
  const prepared = prepareEvents(events);
  if (prepared.valid.length === 0) {
    return { accepted: 0, rejected: prepared.rejected };
  }
  try {
    await writeBatch(client, prepared.valid);
    return { accepted: prepared.valid.length, rejected: prepared.rejected };
  } catch {
    return {
      accepted: 0,
      rejected: prepared.rejected,
      error: "storage_write_failed",
    };
  }
}

/** Locked token_usage idempotency key. */
export function usageIdFor(event: NormalizedEvent): string {
  const requestId = event.request_id ?? "";
  const parts = [
    event.adapter_id,
    event.session_id,
    event.run_id,
    event.source_channel ?? "",
    requestId,
  ];
  if (requestId.length === 0) {
    parts.push(event.observed_at);
  }
  parts.push(event.model_id ?? "");
  return sha256(parts);
}

function prepareEvents(events: unknown[]): {
  valid: NormalizedEvent[];
  rejected: number;
} {
  const valid: NormalizedEvent[] = [];
  let rejected = 0;
  for (const event of events) {
    const parsed = parseEvent(event);
    if (parsed === undefined) {
      rejected += 1;
      continue;
    }
    valid.push(parsed);
  }
  return { valid, rejected };
}

function parseEvent(event: unknown): NormalizedEvent | undefined {
  if (!isNormalizedEvent(event) || event.session_id.length === 0) {
    return undefined;
  }
  redactForStorage(event);
  if (event.kind === "token_usage") {
    try {
      normalizeTokenFields(event);
    } catch {
      return undefined;
    }
  }
  return event;
}

async function writeBatch(client: Client, events: NormalizedEvent[]): Promise<void> {
  const tx = await client.transaction("write");
  try {
    for (const event of events) {
      await writeEvent(tx, event);
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

async function writeEvent(tx: Transaction, event: NormalizedEvent): Promise<void> {
  await ensureSession(tx, event);
  await ensureRun(tx, event);
  if (event.kind === "session_end") {
    await endSession(tx, event);
    return;
  }
  if (event.kind === "subagent_stop") {
    await stopRun(tx, event);
    return;
  }
  if (event.kind === "token_usage") {
    await writeTokenUsage(tx, event);
    return;
  }
  if (event.kind === "mcp_call") {
    await writeMcpCall(tx, event);
    return;
  }
  if (event.kind === "skill_usage") {
    await writeSkillUsage(tx, event);
  }
}

async function ensureSession(tx: Transaction, event: NormalizedEvent): Promise<void> {
  await tx.execute({
    sql: `INSERT INTO sessions (
      session_id, adapter_id, host_kind, workspace_root, started_at, model_id
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      model_id = COALESCE(excluded.model_id, sessions.model_id)`,
    args: [
      event.session_id,
      event.adapter_id,
      event.host_kind ?? "cli",
      event.workspace_root ?? null,
      event.observed_at,
      event.model_id ?? null,
    ],
  });
}

async function ensureRun(tx: Transaction, event: NormalizedEvent): Promise<void> {
  const isSubagent =
    event.kind === "subagent_start" || event.run_id !== event.session_id;
  await tx.execute({
    sql: `INSERT INTO agent_runs (
      run_id, session_id, parent_run_id, adapter_id, agent_role, agent_type,
      status, started_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(run_id) DO NOTHING`,
    args: [
      event.run_id,
      event.session_id,
      isSubagent ? (event.parent_run_id ?? event.session_id) : null,
      event.adapter_id,
      isSubagent ? "subagent" : "parent",
      event.agent_type ?? null,
      "running",
      event.observed_at,
    ],
  });
}

async function endSession(tx: Transaction, event: NormalizedEvent): Promise<void> {
  await tx.execute({
    sql: "UPDATE sessions SET ended_at = ? WHERE session_id = ?",
    args: [event.observed_at, event.session_id],
  });
}

async function stopRun(tx: Transaction, event: NormalizedEvent): Promise<void> {
  await tx.execute({
    sql: `UPDATE agent_runs
      SET status = ?, ended_at = ?, duration_ms = ?
      WHERE run_id = ?`,
    args: [
      event.status ?? "completed",
      event.observed_at,
      event.duration_ms ?? null,
      event.run_id,
    ],
  });
}

async function writeTokenUsage(tx: Transaction, event: NormalizedEvent): Promise<void> {
  if (await shouldSkipTokenWrite(tx, event)) {
    return;
  }
  await replaceWeakerTokenRow(tx, event);
  const tokens = normalizeTokenFields(event);
  await tx.execute(tokenInsert(event, tokens));
}

async function shouldSkipTokenWrite(
  tx: Transaction,
  event: NormalizedEvent,
): Promise<boolean> {
  if (event.request_id === undefined || event.source_channel === "otel") {
    return false;
  }
  const existing = await existingTokenChannel(tx, event);
  return existing === "otel";
}

async function replaceWeakerTokenRow(
  tx: Transaction,
  event: NormalizedEvent,
): Promise<void> {
  if (event.request_id === undefined || event.source_channel !== "otel") {
    return;
  }
  const existing = await existingTokenChannel(tx, event);
  if (existing === undefined || existing === "otel") {
    return;
  }
  await tx.execute({
    sql: "DELETE FROM token_usage WHERE adapter_id = ? AND request_id = ?",
    args: [event.adapter_id, event.request_id],
  });
}

async function existingTokenChannel(
  tx: Transaction,
  event: NormalizedEvent,
): Promise<string | undefined> {
  const result = await tx.execute({
    sql: "SELECT source_channel FROM token_usage WHERE adapter_id = ? AND request_id = ?",
    args: [event.adapter_id, event.request_id ?? ""],
  });
  const value = result.rows[0]?.["source_channel"];
  return typeof value === "string" ? value : undefined;
}

function tokenInsert(
  event: NormalizedEvent,
  tokens: ReturnType<typeof normalizeTokenFields>,
): SqlStatement {
  return {
    sql: `INSERT INTO token_usage (
      usage_id, session_id, run_id, adapter_id, source_channel, observed_at,
      model_id, input_tokens, output_tokens, reasoning_tokens, cache_read_tokens,
      cache_creation_tokens, reasoning_source, est_input_tokens, est_output_tokens,
      est_skill_tokens, skill_name, request_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(usage_id) DO NOTHING`,
    args: [
      usageIdFor(event),
      event.session_id,
      event.run_id,
      event.adapter_id,
      event.source_channel ?? "hook",
      event.observed_at,
      event.model_id ?? null,
      tokens.input_tokens,
      tokens.output_tokens,
      tokens.reasoning_tokens,
      tokens.cache_read_tokens,
      tokens.cache_creation_tokens,
      tokens.reasoning_source,
      tokens.est_input_tokens,
      tokens.est_output_tokens,
      tokens.est_skill_tokens,
      event.skill_name ?? null,
      event.request_id ?? null,
    ],
  };
}

async function writeMcpCall(tx: Transaction, event: NormalizedEvent): Promise<void> {
  await tx.execute({
    sql: `INSERT INTO mcp_calls (
      call_id, session_id, run_id, adapter_id, observed_at, mcp_server_name,
      mcp_tool_name, tokens_in, tokens_out, schema_overhead_tokens, tokens_source,
      duration_ms, outcome
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(call_id) DO NOTHING`,
    args: [
      mcpCallId(event),
      event.session_id,
      event.run_id,
      event.adapter_id,
      event.observed_at,
      event.mcp_server_name ?? null,
      event.mcp_tool_name ?? null,
      event.tokens_in ?? null,
      event.tokens_out ?? null,
      event.schema_overhead_tokens ?? null,
      event.tokens_source ?? "estimated",
      event.duration_ms ?? null,
      event.outcome ?? "unknown",
    ],
  });
}

async function writeSkillUsage(tx: Transaction, event: NormalizedEvent): Promise<void> {
  if (event.skill_name === undefined || event.skill_name.length === 0) {
    throw new Error("missing_skill_name");
  }
  await tx.execute({
    sql: `INSERT INTO skill_usages (
      skill_usage_id, session_id, run_id, adapter_id, observed_at, skill_name,
      trigger, est_skill_tokens, skill_source
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(skill_usage_id) DO NOTHING`,
    args: [
      skillUsageId(event),
      event.session_id,
      event.run_id,
      event.adapter_id,
      event.observed_at,
      event.skill_name,
      event.trigger ?? "unknown",
      null,
      event.skill_source ?? null,
    ],
  });
}

function mcpCallId(event: NormalizedEvent): string {
  const toolUseId = event.idempotency_parts[3] ?? "";
  return sha256([
    event.adapter_id,
    event.session_id,
    event.run_id,
    toolUseId,
    event.mcp_tool_name ?? "",
    event.observed_at,
  ]);
}

function skillUsageId(event: NormalizedEvent): string {
  return sha256([
    event.adapter_id,
    event.session_id,
    event.run_id,
    event.skill_name ?? "",
    event.trigger ?? "",
    event.observed_at,
  ]);
}

function sha256(parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex");
}
