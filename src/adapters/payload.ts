import type { AdapterId, NormalizedEvent, NormalizedEventKind } from "./types.js";

export type AttrMap = Record<string, unknown>;

/** Return a plain object or undefined. */
export function asRecord(value: unknown): AttrMap | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as AttrMap;
  }
  return undefined;
}

/** Merge nested attribute bags used by OpenTelemetry records. */
export function flattenRecord(value: unknown): AttrMap | undefined {
  const record = asRecord(value);
  if (record === undefined) {
    return undefined;
  }
  const nested = asRecord(record["attributes"]);
  return nested === undefined ? record : { ...nested, ...record };
}

/** Read the first present string among documented keys. */
export function readString(record: AttrMap, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

/** Read the first present finite number among documented keys. */
export function readNumber(record: AttrMap, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

/** Parse one JSON object line, or undefined when the line is not usable. */
export function parseJsonLine(line: string): AttrMap | undefined {
  try {
    return asRecord(JSON.parse(line) as unknown);
  } catch {
    return undefined;
  }
}

/** Build a metrics-only event and copy optional numeric or string fields. */
export function buildEvent(
  kind: NormalizedEventKind,
  adapterId: AdapterId,
  record: AttrMap,
  extras: Partial<NormalizedEvent> = {},
): NormalizedEvent | undefined {
  const sessionId = readString(record, ["session_id", "sessionId", "session.id"]);
  const observedAt =
    readString(record, ["timestamp", "event.timestamp", "observed_at"]) ??
    "1970-01-01T00:00:00Z";
  if (sessionId === undefined) {
    return undefined;
  }
  const runId =
    extras.run_id ??
    readString(record, ["run_id", "subagentId", "agent_id", "agent.id"]) ??
    sessionId;
  return {
    kind,
    adapter_id: adapterId,
    session_id: sessionId,
    run_id: runId,
    observed_at: observedAt,
    idempotency_parts: [adapterId, sessionId, runId, kind],
    ...extras,
  };
}

/** Copy defined optional fields onto an event without writing undefined. */
export function withFields(
  event: NormalizedEvent,
  fields: Record<string, string | number | undefined>,
): NormalizedEvent {
  const next: NormalizedEvent = { ...event };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      (next as Record<string, string | number | string[]>)[key] = value;
    }
  }
  return next;
}

/** True when a tool name is an MCP tool under documented naming. */
export function isMcpTool(record: AttrMap): boolean {
  const tool = readString(record, [
    "mcp_tool_name",
    "mcp_tool.name",
    "tool_name",
    "toolName",
  ]);
  if (tool === undefined) {
    return readString(record, ["mcp_server_name", "mcp_server.name"]) !== undefined;
  }
  return (
    tool === "mcp_tool" ||
    tool.startsWith("mcp__") ||
    readString(record, ["mcp_tool.name", "mcp_tool_name"]) !== undefined
  );
}

/** Map documented skill trigger labels onto the locked trigger values. */
export function mapSkillTrigger(value: string | undefined): string {
  if (value === "slash_command" || value === "user-slash") {
    return "slash_command";
  }
  if (value === "skill_md_read") {
    return "skill_md_read";
  }
  if (value === "skill_tool" || value === "claude-proactive") {
    return "skill_tool";
  }
  return "unknown";
}

export type LifecycleKeys = {
  workspace: string[];
  agentType: string[];
  session: string[];
  model?: string[];
};

/** Build a session or subagent lifecycle event from documented keys. */
export function lifecycleEvents(
  kind: NormalizedEventKind,
  adapterId: AdapterId,
  record: AttrMap,
  keys: LifecycleKeys,
): NormalizedEvent[] {
  const event = buildEvent(kind, adapterId, record, {
    source_channel: "hook",
    host_kind: "cli",
    agent_role: kind.startsWith("subagent") ? "subagent" : "parent",
  });
  if (event === undefined) {
    return [];
  }
  return [
    withFields(event, {
      workspace_root: readString(record, keys.workspace),
      agent_type: readString(record, keys.agentType),
      model_id: keys.model === undefined ? undefined : readString(record, keys.model),
      parent_run_id: kind.startsWith("subagent")
        ? readString(record, keys.session)
        : undefined,
      status: kind.endsWith("stop") || kind === "session_end" ? "completed" : "running",
    }),
  ];
}

/** Build an MCP call event and drop payload text. */
export function mcpCallEvents(
  adapterId: AdapterId,
  record: AttrMap,
  channel: string,
  outcome: string,
): NormalizedEvent[] {
  if (!isMcpTool(record)) {
    return [];
  }
  const event = buildEvent("mcp_call", adapterId, record, {
    source_channel: channel,
    tokens_source: "estimated",
  });
  if (event === undefined) {
    return [];
  }
  return [
    withFields(event, {
      mcp_server_name: readString(record, ["mcp_server_name", "mcp_server.name"]),
      mcp_tool_name: readString(record, [
        "mcp_tool_name",
        "mcp_tool.name",
        "tool_name",
        "toolName",
      ]),
      duration_ms: readNumber(record, ["duration_ms", "durationMs"]),
      outcome,
    }),
  ];
}

/** Build a skill usage event that keeps the skill name only. */
export function skillUsageEvents(
  adapterId: AdapterId,
  record: AttrMap,
  triggerKeys: string[],
  sourceKeys: string[],
): NormalizedEvent[] {
  const skill = readString(record, ["skill.name", "skill_name"]);
  const event = buildEvent("skill_usage", adapterId, record, {
    source_channel: "otel",
  });
  if (event === undefined || skill === undefined) {
    return [];
  }
  return [
    withFields(event, {
      skill_name: skill,
      skill_source: readString(record, sourceKeys),
      trigger: mapSkillTrigger(readString(record, triggerKeys)),
    }),
  ];
}

/** Read a documented tools list and drop schema text. */
export function toolsListEvents(
  adapterId: AdapterId,
  record: AttrMap,
): NormalizedEvent[] {
  const tools = record["tools"];
  if (!Array.isArray(tools)) {
    return [];
  }
  const events: NormalizedEvent[] = [];
  for (const tool of tools) {
    const item = asRecord(tool);
    const name = item === undefined ? undefined : readString(item, ["name"]);
    const event = buildEvent("mcp_call", adapterId, record, {
      tokens_source: "estimated",
    });
    if (event === undefined || name === undefined) {
      continue;
    }
    events.push(withFields(event, { mcp_tool_name: name }));
  }
  return events;
}
