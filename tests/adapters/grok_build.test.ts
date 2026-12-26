import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { grokBuildAdapter } from "../../src/adapters/grok_build.js";

const SESSION = {
  hookEventName: "subagent_start",
  hook_event_name: "SubagentStart",
  sessionId: "sess-g",
  cwd: "/tmp/ws",
  workspaceRoot: "/tmp/ws",
  timestamp: "2026-12-26T00:00:00Z",
  subagentId: "sub-1",
  subagentType: "explore",
};

describe("grokBuildAdapter hooks", () => {
  it("turns a documented SubagentStart hook into a subagent_start event", () => {
    const events = grokBuildAdapter.parseHook(SESSION);
    expect(events).toHaveLength(1);
    expect(events[0]?.kind).toBe("subagent_start");
    expect(events[0]?.run_id).toBe("sub-1");
    expect(events[0]?.agent_type).toBe("explore");
    expect(events[0]?.session_id).toBe("sess-g");
  });

  it("ignores an unknown hook event name", () => {
    expect(
      grokBuildAdapter.parseHook({
        ...SESSION,
        hook_event_name: "Notification",
        hookEventName: "notification",
      }),
    ).toEqual([]);
  });
});

describe("grokBuildAdapter OpenTelemetry", () => {
  it("sets reasoning_source exact when grok_code.api_request has reasoning_tokens", () => {
    const events = grokBuildAdapter.parseOtel({
      "event.name": "grok_code.api_request",
      "session.id": "sess-g",
      "event.timestamp": "2026-12-26T00:00:01Z",
      model: "grok-4",
      input_tokens: 11,
      output_tokens: 5,
      reasoning_tokens: 3,
      request_id: "req-g",
    });
    expect(events[0]?.kind).toBe("token_usage");
    expect(events[0]?.reasoning_tokens).toBe(3);
    expect(events[0]?.reasoning_source).toBe("exact");
  });

  it("maps grok_code.tool_result MCP events and discards payload text", () => {
    const events = grokBuildAdapter.parseOtel({
      "event.name": "grok_code.tool_result",
      "session.id": "sess-g",
      "event.timestamp": "2026-12-26T00:00:02Z",
      tool_name: "mcp_tool",
      "mcp_tool.name": "search",
      "mcp_server.name": "docs",
      duration_ms: 12,
      tool_use_id: "tool-1",
      tool_output: "secret payload",
      outcome: "success",
    });
    expect(events[0]?.kind).toBe("mcp_call");
    expect(events[0]?.mcp_tool_name).toBe("search");
    expect(events[0]?.duration_ms).toBe(12);
    expect(JSON.stringify(events)).not.toContain("secret payload");
  });
});

describe("grokBuildAdapter skills and tools list", () => {
  it("maps grok_code.skill_activated to skill_usage with skill name only", () => {
    const events = grokBuildAdapter.parseOtel({
      "event.name": "grok_code.skill_activated",
      "session.id": "sess-g",
      "event.timestamp": "2026-12-26T00:00:03Z",
      "skill.name": "write-clean-codes",
      skill_source: "user",
      trigger: "skill_md_read",
      skill_body: "# secret markdown",
    });
    expect(events[0]?.kind).toBe("skill_usage");
    expect(events[0]?.skill_name).toBe("write-clean-codes");
    expect(JSON.stringify(events)).not.toContain("secret markdown");
  });

  it("discards MCP schema text from a documented tools list", () => {
    const events = grokBuildAdapter.parseOtel({
      "session.id": "sess-g",
      "event.timestamp": "2026-12-26T00:00:04Z",
      tools: [{ name: "search", inputSchema: { secret: "schema-text" } }],
    });
    expect(events[0]?.adapter_id).toBe("grok-build");
    expect(events[0]?.mcp_tool_name).toBe("search");
    expect(events[0]?.schema_overhead_tokens).toBeUndefined();
    expect(JSON.stringify(events[0])).not.toContain("schema-text");
  });
});

describe("grokBuildAdapter transcripts and safeguarding", () => {
  it("yields no token row for a transcript line without usage fields", () => {
    expect(
      grokBuildAdapter.parseTranscriptLine(
        JSON.stringify({ session_id: "sess-g", type: "message" }),
      ),
    ).toEqual([]);
  });

  it("never reads Grok credential files", () => {
    const source = readFileSync(
      new URL("../../src/adapters/grok_build.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/auth\.json|credentials|cookie|oauth/i);
    expect(grokBuildAdapter.parseHook({ sessionId: "sess-g" })).toEqual([]);
  });

  it("discards prompt fields on grok_code.user_prompt", () => {
    const events = grokBuildAdapter.parseOtel({
      "event.name": "grok_code.user_prompt",
      "session.id": "sess-g",
      "event.timestamp": "2026-12-26T00:00:05Z",
      prompt: "never keep this prompt",
      prompt_length: 22,
    });
    expect(JSON.stringify(events)).not.toContain("never keep this prompt");
  });
});
