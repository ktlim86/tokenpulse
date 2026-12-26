import { describe, expect, it } from "vitest";
import {
  ADAPTER_METHOD_NAMES,
  NORMALIZED_EVENT_FIELDS,
  emptyEventsForPayload,
  isNormalizedEvent,
  type AgentAdapter,
  type NormalizedEvent,
} from "../../src/adapters/types.js";

const sampleEvent: NormalizedEvent = {
  kind: "token_usage",
  adapter_id: "grok-build",
  session_id: "sess-1",
  run_id: "run-1",
  observed_at: "2026-12-26T00:00:00Z",
  idempotency_parts: ["grok-build", "sess-1"],
  input_tokens: 12,
  output_tokens: 4,
};

describe("NormalizedEvent", () => {
  it("carries only metrics fields named in the locked spec", () => {
    expect(isNormalizedEvent(sampleEvent)).toBe(true);
    expect(NORMALIZED_EVENT_FIELDS).toContain("input_tokens");
    expect(NORMALIZED_EVENT_FIELDS).toContain("skill_name");
    expect(NORMALIZED_EVENT_FIELDS).not.toContain("prompt");
    expect(NORMALIZED_EVENT_FIELDS).not.toContain("message");
  });

  it("rejects an event that includes prompt text", () => {
    expect(
      isNormalizedEvent({
        ...sampleEvent,
        prompt: "secret user text",
      }),
    ).toBe(false);
  });
});

describe("AgentAdapter contract", () => {
  it("exposes no method that returns prompt text or credentials", () => {
    expect(ADAPTER_METHOD_NAMES).toEqual([
      "detect",
      "parseHook",
      "parseOtel",
      "parseTranscriptLine",
    ]);
    const adapter: AgentAdapter = {
      id: "claude-code",
      detect: () => false,
      parseHook: (payload) => emptyEventsForPayload(payload),
      parseOtel: (payload) => emptyEventsForPayload(payload),
      parseTranscriptLine: () => [],
    };
    expect(Object.keys(adapter).sort()).toEqual(
      ["detect", "id", "parseHook", "parseOtel", "parseTranscriptLine"].sort(),
    );
  });

  it("returns an empty event list when a parser receives a non-object payload", () => {
    expect(emptyEventsForPayload("raw prompt")).toEqual([]);
    expect(emptyEventsForPayload(null)).toEqual([]);
    expect(emptyEventsForPayload(12)).toEqual([]);
    expect(emptyEventsForPayload({ session_id: "sess-1" })).toEqual([]);
  });
});
