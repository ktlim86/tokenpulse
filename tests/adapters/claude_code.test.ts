import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { claudeCodeAdapter } from "../../src/adapters/claude_code.js";

describe("claudeCodeAdapter hooks", () => {
  it("turns a documented SubagentStart hook into a subagent_start event", () => {
    const events = claudeCodeAdapter.parseHook({
      session_id: "abc123",
      hook_event_name: "SubagentStart",
      agent_id: "agent-abc123",
      agent_type: "Explore",
      cwd: "/tmp/ws",
    });
    expect(events[0]?.kind).toBe("subagent_start");
    expect(events[0]?.run_id).toBe("agent-abc123");
    expect(events[0]?.agent_type).toBe("Explore");
  });

  it("returns an empty event list for a malformed hook payload", () => {
    expect(claudeCodeAdapter.parseHook("nope")).toEqual([]);
    expect(claudeCodeAdapter.parseHook(null)).toEqual([]);
  });
});

describe("claudeCodeAdapter OpenTelemetry tokens", () => {
  it("stores exact input, output, cache read, and cache creation tokens", () => {
    const events = claudeCodeAdapter.parseOtel({
      "event.name": "claude_code.api_request",
      "session.id": "abc123",
      "event.timestamp": "2026-12-26T00:00:01Z",
      model: "claude-sonnet-5",
      input_tokens: 9,
      output_tokens: 4,
      cache_read_tokens: 3,
      cache_creation_tokens: 2,
      request_id: "req_011",
    });
    expect(events[0]?.input_tokens).toBe(9);
    expect(events[0]?.output_tokens).toBe(4);
    expect(events[0]?.cache_read_tokens).toBe(3);
    expect(events[0]?.cache_creation_tokens).toBe(2);
  });

  it("leaves reasoning_tokens unset when thinking tokens are missing", () => {
    const events = claudeCodeAdapter.parseOtel({
      "event.name": "claude_code.api_request",
      "session.id": "abc123",
      "event.timestamp": "2026-12-26T00:00:01Z",
      input_tokens: 9,
      output_tokens: 4,
    });
    expect(events[0]?.reasoning_tokens).toBeUndefined();
    expect(events[0]?.reasoning_source).toBe("estimated");
  });
});

describe("claudeCodeAdapter MCP skills and tools", () => {
  it("maps a Claude MCP tool result and discards payload text", () => {
    const events = claudeCodeAdapter.parseOtel({
      "event.name": "claude_code.tool_result",
      "session.id": "abc123",
      "event.timestamp": "2026-12-26T00:00:02Z",
      tool_name: "mcp__docs__search",
      mcp_server_name: "docs",
      mcp_tool_name: "search",
      duration_ms: 8,
      tool_input: "secret args",
    });
    expect(events[0]?.kind).toBe("mcp_call");
    expect(events[0]?.mcp_server_name).toBe("docs");
    expect(events[0]?.mcp_tool_name).toBe("search");
    expect(JSON.stringify(events)).not.toContain("secret args");
  });
});

describe("claudeCodeAdapter skills and tools list", () => {
  it("maps skill activation to skill_usage with skill name only", () => {
    const events = claudeCodeAdapter.parseOtel({
      "event.name": "claude_code.skill_activated",
      "session.id": "abc123",
      "event.timestamp": "2026-12-26T00:00:03Z",
      "skill.name": "deep-review",
      invocation_trigger: "user-slash",
      "skill.source": "userSettings",
      skill_body: "full markdown",
    });
    expect(events[0]?.skill_name).toBe("deep-review");
    expect(JSON.stringify(events)).not.toContain("full markdown");
  });

  it("discards MCP schema text from a documented tools list", () => {
    const events = claudeCodeAdapter.parseOtel({
      session_id: "abc123",
      "event.timestamp": "2026-12-26T00:00:04Z",
      tools: [{ name: "search", inputSchema: { hidden: "schema-text" } }],
    });
    expect(events[0]?.session_id).toBe("abc123");
    expect(events[0]?.tokens_source).toBe("estimated");
    expect(JSON.stringify(events).includes("schema-text")).toBe(false);
  });
});

describe("claudeCodeAdapter safeguarding", () => {
  it("never reads Claude credential files or session cookies", () => {
    const source = readFileSync(
      new URL("../../src/adapters/claude_code.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/credentials|cookie|oauth|\.claude\.json/i);
  });

  it("discards transcript message text after metrics extraction", () => {
    const events = claudeCodeAdapter.parseTranscriptLine(
      JSON.stringify({
        type: "assistant",
        sessionId: "abc123",
        timestamp: "2026-12-26T00:00:05Z",
        uuid: "msg-1",
        message: {
          model: "claude-sonnet-5",
          content: "secret assistant text",
          usage: {
            input_tokens: 6,
            output_tokens: 2,
            cache_read_input_tokens: 1,
            cache_creation_input_tokens: 1,
          },
        },
      }),
    );
    expect(events[0]?.input_tokens).toBe(6);
    expect(events[0]?.cache_read_tokens).toBe(1);
    expect(JSON.stringify(events)).not.toContain("secret assistant text");
  });
});
