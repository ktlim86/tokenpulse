import { describe, expect, it } from "vitest";
import { emptyEventsForPayload, type AgentAdapter } from "../../src/adapters/types.js";
import { UnknownAdapterError, createRegistry } from "../../src/adapters/registry.js";

function stubAdapter(id: AgentAdapter["id"]): AgentAdapter {
  return {
    id,
    detect: () => true,
    parseHook: (payload) => emptyEventsForPayload(payload),
    parseOtel: (payload) => emptyEventsForPayload(payload),
    parseTranscriptLine: () => [],
  };
}

describe("createRegistry", () => {
  it("returns an adapter by grok-build or claude-code", () => {
    const registry = createRegistry([
      stubAdapter("grok-build"),
      stubAdapter("claude-code"),
    ]);
    expect(registry.getAdapter("grok-build").id).toBe("grok-build");
    expect(registry.getAdapter("claude-code").id).toBe("claude-code");
  });

  it("returns a named error for an unknown adapter id", () => {
    const registry = createRegistry([stubAdapter("grok-build")]);
    expect(() => registry.getAdapter("codex")).toThrow(UnknownAdapterError);
    expect(() => registry.getAdapter("codex")).toThrow(/unknown_adapter/);
  });

  it("lets a registered parser return an empty list for a non-object payload", () => {
    const registry = createRegistry([stubAdapter("grok-build")]);
    expect(registry.getAdapter("grok-build").parseHook("nope")).toEqual([]);
  });
});
