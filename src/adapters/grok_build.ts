import type { AdapterDetectInput, AgentAdapter, NormalizedEvent } from "./types.js";
import {
  asRecord,
  buildEvent,
  flattenRecord,
  isMcpTool,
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
  session_start: "session_start",
  SessionEnd: "session_end",
  session_end: "session_end",
  SubagentStart: "subagent_start",
  subagent_start: "subagent_start",
  SubagentStop: "subagent_stop",
  subagent_stop: "subagent_stop",
  SubagentEnd: "subagent_stop",
};

const LIFE_KEYS = {
  workspace: ["workspaceRoot", "cwd"],
  agentType: ["subagentType", "agent_type"],
  session: ["sessionId", "session_id"],
};

/** Grok Build adapter for official hooks, OpenTelemetry, and local transcripts. */
export const grokBuildAdapter: AgentAdapter = {
  id: "grok-build",
  detect: grokDetect,
  parseHook: grokParseHook,
  parseOtel: grokParseOtel,
  parseTranscriptLine: grokParseTranscriptLine,
};

function grokDetect(input: AdapterDetectInput): boolean {
  const record = flattenRecord(input.payload);
  if (record === undefined) {
    return false;
  }
  const eventName = readString(record, ["event.name", "hookEventName"]) ?? "";
  return record["sessionId"] !== undefined || eventName.startsWith("grok_code.");
}

function grokParseHook(payload: unknown): NormalizedEvent[] {
  const record = flattenRecord(payload);
  if (record === undefined) {
    return [];
  }
  const name = readString(record, ["hook_event_name", "hookEventName"]) ?? "";
  const kind = HOOK_KINDS[name];
  if (kind !== undefined) {
    return lifecycleEvents(kind, "grok-build", record, LIFE_KEYS);
  }
  if (name === "PostToolUse" || name === "post_tool_use") {
    return isMcpTool(record)
      ? mcpCallEvents("grok-build", record, "hook", "unknown")
      : [];
  }
  return [];
}

function grokParseOtel(payload: unknown): NormalizedEvent[] {
  const record = flattenRecord(payload);
  if (record === undefined) {
    return [];
  }
  const tools = toolsListEvents("grok-build", record);
  if (tools.length > 0) {
    return tools;
  }
  const name = readString(record, ["event.name", "name"]) ?? "";
  if (name === "grok_code.api_request") {
    return grokTokenEvent(record, "otel");
  }
  if (name === "grok_code.tool_result") {
    return mcpCallEvents(
      "grok-build",
      record,
      "otel",
      readString(record, ["outcome"]) ?? "unknown",
    );
  }
  if (name === "grok_code.skill_activated") {
    return skillUsageEvents("grok-build", record, ["trigger"], ["skill_source"]);
  }
  return grokLifecycleOtel(name, record);
}

function grokTokenEvent(
  record: Record<string, unknown>,
  channel: string,
): NormalizedEvent[] {
  const event = buildEvent("token_usage", "grok-build", record, {
    source_channel: channel,
  });
  if (event === undefined) {
    return [];
  }
  const reasoning = readNumber(record, ["reasoning_tokens"]);
  return [
    withFields(event, {
      model_id: readString(record, ["model"]),
      request_id: readString(record, ["request_id", "prompt.id"]),
      input_tokens: readNumber(record, ["input_tokens"]),
      output_tokens: readNumber(record, ["output_tokens"]),
      reasoning_tokens: reasoning,
      cache_read_tokens: readNumber(record, ["cache_read_tokens"]),
      reasoning_source: reasoning === undefined ? "estimated" : "exact",
    }),
  ];
}

function grokLifecycleOtel(
  name: string,
  record: Record<string, unknown>,
): NormalizedEvent[] {
  if (name === "grok_code.session_start") {
    return lifecycleEvents("session_start", "grok-build", record, LIFE_KEYS);
  }
  if (name === "grok_code.session_end") {
    return lifecycleEvents("session_end", "grok-build", record, LIFE_KEYS);
  }
  if (name === "grok_code.subagent") {
    const phase = readString(record, ["phase"]);
    const kind = phase === "completed" ? "subagent_stop" : "subagent_start";
    return lifecycleEvents(kind, "grok-build", record, LIFE_KEYS);
  }
  return [];
}

function grokParseTranscriptLine(line: string): NormalizedEvent[] {
  const record = parseJsonLine(line);
  if (record === undefined) {
    return [];
  }
  const usage = asRecord(record["usage"]) ?? record;
  if (readNumber(usage, ["input_tokens", "output_tokens"]) === undefined) {
    return [];
  }
  return grokTokenEvent({ ...record, ...usage }, "transcript");
}
