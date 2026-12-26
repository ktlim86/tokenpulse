import type { AdapterDetectInput, AgentAdapter, NormalizedEvent } from "./types.js";
import {
  asRecord,
  buildEvent,
  flattenRecord,
  lifecycleEvents,
  mcpCallEvents,
  parseJsonLine,
  readNumber,
  readString,
  skillUsageEvents,
  toolsListEvents,
  withFields,
} from "./payload.js";

const HOOK_KINDS: Record<string, NormalizedEvent["kind"]> = {
  SessionStart: "session_start",
  SessionEnd: "session_end",
  SubagentStart: "subagent_start",
  SubagentStop: "subagent_stop",
};

const LIFE_KEYS = {
  workspace: ["cwd"],
  agentType: ["agent_type"],
  session: ["session_id"],
  model: ["model"],
};

/** Claude Code adapter for official hooks, OpenTelemetry, and local transcripts. */
export const claudeCodeAdapter: AgentAdapter = {
  id: "claude-code",
  detect: claudeDetect,
  parseHook: claudeParseHook,
  parseOtel: claudeParseOtel,
  parseTranscriptLine: claudeParseTranscriptLine,
};

function claudeDetect(input: AdapterDetectInput): boolean {
  const record = flattenRecord(input.payload);
  if (record === undefined) {
    return false;
  }
  const eventName = readString(record, ["event.name", "hook_event_name"]) ?? "";
  return record["session_id"] !== undefined || eventName.startsWith("claude_code.");
}

function claudeParseHook(payload: unknown): NormalizedEvent[] {
  const record = flattenRecord(payload);
  if (record === undefined) {
    return [];
  }
  const name = readString(record, ["hook_event_name"]) ?? "";
  const kind = HOOK_KINDS[name];
  if (kind !== undefined) {
    return lifecycleEvents(kind, "claude-code", record, LIFE_KEYS);
  }
  if (name === "PostToolUse") {
    return claudeHookMcp(record);
  }
  return [];
}

function claudeHookMcp(record: Record<string, unknown>): NormalizedEvent[] {
  const server = asRecord(record["mcp_server"]);
  const merged =
    server === undefined
      ? record
      : { ...record, mcp_server_name: readString(server, ["name"]) };
  return mcpCallEvents("claude-code", merged, "hook", "unknown");
}

function claudeParseOtel(payload: unknown): NormalizedEvent[] {
  const record = flattenRecord(payload);
  if (record === undefined) {
    return [];
  }
  const tools = toolsListEvents("claude-code", record);
  if (tools.length > 0) {
    return tools;
  }
  return claudeOtelByName(readString(record, ["event.name", "name"]) ?? "", record);
}

function claudeOtelByName(
  name: string,
  record: Record<string, unknown>,
): NormalizedEvent[] {
  if (name.endsWith("api_request")) {
    return claudeTokenEvent(record, "otel");
  }
  if (name.endsWith("tool_result")) {
    const failed = readString(record, ["success"]) === "false";
    return mcpCallEvents("claude-code", record, "otel", failed ? "failure" : "success");
  }
  if (name.endsWith("skill_activated")) {
    return skillUsageEvents(
      "claude-code",
      record,
      ["invocation_trigger", "trigger"],
      ["skill.source", "skill_source"],
    );
  }
  if (name.endsWith("subagent_completed")) {
    return lifecycleEvents("subagent_stop", "claude-code", record, LIFE_KEYS);
  }
  return [];
}

function claudeTokenEvent(
  record: Record<string, unknown>,
  channel: string,
): NormalizedEvent[] {
  const event = buildEvent("token_usage", "claude-code", record, {
    source_channel: channel,
  });
  if (event === undefined) {
    return [];
  }
  return [
    withFields(event, {
      model_id: readString(record, ["model"]),
      request_id: readString(record, ["request_id", "uuid"]),
      input_tokens: readNumber(record, ["input_tokens"]),
      output_tokens: readNumber(record, ["output_tokens"]),
      cache_read_tokens: readNumber(record, [
        "cache_read_tokens",
        "cache_read_input_tokens",
      ]),
      cache_creation_tokens: readNumber(record, [
        "cache_creation_tokens",
        "cache_creation_input_tokens",
      ]),
      reasoning_source: "estimated",
    }),
  ];
}

function claudeParseTranscriptLine(line: string): NormalizedEvent[] {
  const record = parseJsonLine(line);
  if (record === undefined) {
    return [];
  }
  const message = asRecord(record["message"]);
  const usage = message === undefined ? undefined : asRecord(message["usage"]);
  if (usage === undefined) {
    return [];
  }
  return claudeTokenEvent(
    {
      ...record,
      ...usage,
      model: message === undefined ? undefined : message["model"],
      session_id: readString(record, ["sessionId", "session_id"]),
    },
    "transcript",
  );
}
