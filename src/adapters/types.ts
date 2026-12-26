export type AdapterId = "grok-build" | "claude-code";

export type NormalizedEventKind =
  | "session_start"
  | "session_end"
  | "subagent_start"
  | "subagent_stop"
  | "token_usage"
  | "mcp_call"
  | "skill_usage";

export type AdapterDetectInput = {
  source: "hook" | "otel" | "transcript";
  payload: unknown;
};

export type NormalizedEvent = {
  kind: NormalizedEventKind;
  adapter_id: AdapterId;
  session_id: string;
  run_id: string;
  observed_at: string;
  idempotency_parts: string[];
  host_kind?: string;
  workspace_root?: string;
  model_id?: string;
  parent_run_id?: string;
  agent_role?: string;
  agent_type?: string;
  status?: string;
  duration_ms?: number;
  source_channel?: string;
  input_tokens?: number;
  output_tokens?: number;
  reasoning_tokens?: number;
  cache_read_tokens?: number;
  cache_creation_tokens?: number;
  reasoning_source?: string;
  est_input_tokens?: number;
  est_output_tokens?: number;
  est_skill_tokens?: number;
  skill_name?: string;
  request_id?: string;
  mcp_server_name?: string;
  mcp_tool_name?: string;
  tokens_in?: number;
  tokens_out?: number;
  schema_overhead_tokens?: number;
  tokens_source?: string;
  outcome?: string;
  trigger?: string;
  skill_source?: string;
};

/** Parse contract every coding-agent adapter must implement. */
export interface AgentAdapter {
  readonly id: AdapterId;
  detect(input: AdapterDetectInput): boolean;
  parseHook(payload: unknown): NormalizedEvent[];
  parseOtel(payload: unknown): NormalizedEvent[];
  parseTranscriptLine(line: string): NormalizedEvent[];
}

/** Metrics-only field names allowed on a NormalizedEvent. */
export const NORMALIZED_EVENT_FIELDS = [
  "kind",
  "adapter_id",
  "session_id",
  "run_id",
  "observed_at",
  "idempotency_parts",
  "host_kind",
  "workspace_root",
  "model_id",
  "parent_run_id",
  "agent_role",
  "agent_type",
  "status",
  "duration_ms",
  "source_channel",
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
  "mcp_server_name",
  "mcp_tool_name",
  "tokens_in",
  "tokens_out",
  "schema_overhead_tokens",
  "tokens_source",
  "outcome",
  "trigger",
  "skill_source",
] as const;

/** Adapter methods that may run against provider payloads. */
export const ADAPTER_METHOD_NAMES = [
  "detect",
  "parseHook",
  "parseOtel",
  "parseTranscriptLine",
] as const;

const EVENT_KINDS = new Set<string>([
  "session_start",
  "session_end",
  "subagent_start",
  "subagent_stop",
  "token_usage",
  "mcp_call",
  "skill_usage",
]);

const ADAPTER_IDS = new Set<string>(["grok-build", "claude-code"]);
const ALLOWED_FIELDS = new Set<string>(NORMALIZED_EVENT_FIELDS);

/** Return true when value is a metrics-only NormalizedEvent. */
export function isNormalizedEvent(value: unknown): value is NormalizedEvent {
  if (!isPlainObject(value) || hasUnknownField(value)) {
    return false;
  }
  return hasRequiredEventFields(value);
}

/** Return an empty list when a parser payload is not a usable object. */
export function emptyEventsForPayload(payload: unknown): NormalizedEvent[] {
  if (!isPlainObject(payload)) {
    return [];
  }
  return [];
}

function hasUnknownField(value: Record<string, unknown>): boolean {
  return Object.keys(value).some((key) => !ALLOWED_FIELDS.has(key));
}

function hasRequiredEventFields(value: Record<string, unknown>): boolean {
  return (
    typeof value["kind"] === "string" &&
    EVENT_KINDS.has(value["kind"]) &&
    typeof value["adapter_id"] === "string" &&
    ADAPTER_IDS.has(value["adapter_id"]) &&
    typeof value["session_id"] === "string" &&
    typeof value["run_id"] === "string" &&
    typeof value["observed_at"] === "string" &&
    Array.isArray(value["idempotency_parts"])
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
