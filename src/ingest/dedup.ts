import { createHash } from "node:crypto";
import type { Client } from "@libsql/client";
import type { AdapterId, NormalizedEvent } from "../adapters/types.js";
import { applyEvents, type ApplyResult } from "./apply.js";

export type HookSighting = {
  adapter_id: AdapterId;
  session_id: string;
  event_name: string;
  observed_at: string;
  tool_use_id?: string;
  cwd?: string;
  tool_name?: string;
};

export type DedupFilterResult = {
  kept: HookSighting[];
  deduped: number;
};

export type DedupIngestResult = ApplyResult & { deduped: number };

const DEDUP_TABLE_SQL = `CREATE TABLE IF NOT EXISTS hook_dedup (
  sighting_id INTEGER PRIMARY KEY AUTOINCREMENT,
  adapter_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  tool_use_id TEXT,
  cwd TEXT,
  tool_name TEXT,
  observed_at TEXT NOT NULL,
  fingerprint TEXT NOT NULL
)`;

/** SHA-256 of session correlation, event name, tool_use_id, and cwd. */
export function hookFingerprint(sighting: HookSighting): string {
  return createHash("sha256")
    .update(
      [
        sighting.session_id,
        normalizeEventName(sighting.event_name),
        sighting.tool_use_id ?? "",
        sighting.cwd ?? "",
      ].join("|"),
    )
    .digest("hex");
}

/** Keep the first write of a duplicate hook pair and count dropped events. */
export function filterDuplicateHooks(
  sightings: HookSighting[],
  windowMs: number,
  prior: HookSighting[] = [],
): DedupFilterResult {
  const kept: HookSighting[] = [];
  const seen = [...prior];
  let deduped = 0;
  for (const sighting of sightings) {
    if (seen.some((earlier) => isDuplicateHook(earlier, sighting, windowMs))) {
      deduped += 1;
      continue;
    }
    kept.push(sighting);
    seen.push(sighting);
  }
  return { kept, deduped };
}

/** Read metrics-only hook fields used by the locked dedup rule. */
export function sightingFromHook(
  adapterId: AdapterId,
  payload: Record<string, unknown>,
): HookSighting {
  const sessionId = readText(payload, sessionKeys(adapterId)) ?? "";
  const sighting: HookSighting = {
    adapter_id: adapterId,
    session_id: sessionId,
    event_name: readText(payload, ["hook_event_name", "hookEventName"]) ?? "",
    observed_at:
      readText(payload, ["timestamp", "observed_at"]) ?? "1970-01-01T00:00:00Z",
  };
  assignOptional(sighting, "tool_use_id", readText(payload, ["tool_use_id"]));
  assignOptional(sighting, "cwd", readText(payload, ["cwd", "workspaceRoot"]));
  assignOptional(
    sighting,
    "tool_name",
    readText(payload, ["mcp_tool_name", "tool_name", "toolName"]),
  );
  return sighting;
}

/** Persist kept hook sightings and write their MCP rows after dedup. */
export async function ingestDedupedHooks(
  client: Client,
  sightings: HookSighting[],
  windowMs: number,
): Promise<DedupIngestResult> {
  await client.execute(DEDUP_TABLE_SQL);
  const prior = await loadRecentSightings(client);
  const filtered = filterDuplicateHooks(sightings, windowMs, prior);
  await rememberSightings(client, filtered.kept);
  const applied = await applyEvents(client, filtered.kept.map(toMcpEvent));
  return { ...applied, deduped: filtered.deduped };
}

function isDuplicateHook(
  earlier: HookSighting,
  next: HookSighting,
  windowMs: number,
): boolean {
  if (!withinWindow(earlier.observed_at, next.observed_at, windowMs)) {
    return false;
  }
  if (normalizeEventName(earlier.event_name) !== normalizeEventName(next.event_name)) {
    return false;
  }
  if (hasToolUseId(next) && hasToolUseId(earlier)) {
    return earlier.tool_use_id === next.tool_use_id;
  }
  return isCompatFallbackDuplicate(earlier, next);
}

function isCompatFallbackDuplicate(earlier: HookSighting, next: HookSighting): boolean {
  if (hasToolUseId(earlier) || hasToolUseId(next)) {
    return false;
  }
  if (next.tool_name === undefined || next.tool_name.length === 0) {
    return false;
  }
  return (
    earlier.adapter_id !== next.adapter_id &&
    (earlier.cwd ?? "") === (next.cwd ?? "") &&
    (earlier.tool_name ?? "") === next.tool_name
  );
}

function hasToolUseId(sighting: HookSighting): boolean {
  return sighting.tool_use_id !== undefined && sighting.tool_use_id.length > 0;
}

function withinWindow(left: string, right: string, windowMs: number): boolean {
  const delta = Math.abs(Date.parse(left) - Date.parse(right));
  return Number.isFinite(delta) && delta <= windowMs;
}

function normalizeEventName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function loadRecentSightings(client: Client): Promise<HookSighting[]> {
  const result = await client.execute(
    `SELECT adapter_id, session_id, event_name, tool_use_id, cwd, tool_name, observed_at
     FROM hook_dedup`,
  );
  return result.rows.map(rowToSighting).filter((row) => row !== undefined);
}

function rowToSighting(row: Record<string, unknown>): HookSighting | undefined {
  const adapterId = row["adapter_id"];
  const sessionId = row["session_id"];
  const eventName = row["event_name"];
  const observedAt = row["observed_at"];
  if (
    (adapterId !== "grok-build" && adapterId !== "claude-code") ||
    typeof sessionId !== "string" ||
    typeof eventName !== "string" ||
    typeof observedAt !== "string"
  ) {
    return undefined;
  }
  const sighting: HookSighting = {
    adapter_id: adapterId,
    session_id: sessionId,
    event_name: eventName,
    observed_at: observedAt,
  };
  assignOptional(sighting, "tool_use_id", textOrUndefined(row["tool_use_id"]));
  assignOptional(sighting, "cwd", textOrUndefined(row["cwd"]));
  assignOptional(sighting, "tool_name", textOrUndefined(row["tool_name"]));
  return sighting;
}

async function rememberSightings(
  client: Client,
  sightings: HookSighting[],
): Promise<void> {
  for (const sighting of sightings) {
    await client.execute({
      sql: `INSERT INTO hook_dedup (
        adapter_id, session_id, event_name, tool_use_id, cwd, tool_name,
        observed_at, fingerprint
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        sighting.adapter_id,
        sighting.session_id,
        sighting.event_name,
        sighting.tool_use_id ?? null,
        sighting.cwd ?? null,
        sighting.tool_name ?? null,
        sighting.observed_at,
        hookFingerprint(sighting),
      ],
    });
  }
}

function toMcpEvent(sighting: HookSighting): NormalizedEvent {
  const event: NormalizedEvent = {
    kind: "mcp_call",
    adapter_id: sighting.adapter_id,
    session_id: sighting.session_id,
    run_id: sighting.session_id,
    observed_at: sighting.observed_at,
    idempotency_parts: [
      sighting.adapter_id,
      sighting.session_id,
      sighting.tool_use_id ?? "",
      sighting.event_name,
    ],
    source_channel: "hook",
    tokens_source: "estimated",
  };
  if (sighting.tool_name !== undefined) {
    event.mcp_tool_name = sighting.tool_name;
  }
  if (sighting.cwd !== undefined) {
    event.workspace_root = sighting.cwd;
  }
  return event;
}

function sessionKeys(adapterId: AdapterId): string[] {
  return adapterId === "grok-build"
    ? ["sessionId", "session_id"]
    : ["session_id", "sessionId"];
}

function readText(
  payload: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

function assignOptional(
  sighting: HookSighting,
  key: "tool_use_id" | "cwd" | "tool_name",
  value: string | undefined,
): void {
  if (value !== undefined) {
    sighting[key] = value;
  }
}

function textOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
