import { describe, expect, it } from "vitest";
import {
  buildEvent,
  flattenRecord,
  isMcpTool,
  lifecycleEvents,
  mapSkillTrigger,
  mcpCallEvents,
  parseJsonLine,
  readNumber,
  readString,
  skillUsageEvents,
  toolsListEvents,
  withFields,
} from "../../src/adapters/payload.js";

describe("payload readers", () => {
  it("reads documented string and number keys from a flattened record", () => {
    const record = flattenRecord({
      attributes: { "session.id": "sess-1" },
      input_tokens: 4,
    });
    expect(record).toBeDefined();
    expect(readString(record ?? {}, ["session.id"])).toBe("sess-1");
    expect(readNumber(record ?? {}, ["input_tokens"])).toBe(4);
  });

  it("returns undefined for a malformed JSON line", () => {
    expect(parseJsonLine("{")).toBeUndefined();
    expect(parseJsonLine("[]")).toBeUndefined();
  });
});

describe("payload event builders", () => {
  it("builds a metrics event and copies defined optional fields", () => {
    const event = buildEvent("session_start", "grok-build", {
      sessionId: "sess-1",
      timestamp: "2026-12-26T00:00:00Z",
    });
    expect(event?.session_id).toBe("sess-1");
    if (event === undefined) {
      throw new Error("expected event");
    }
    const next = withFields(event, { model_id: "grok-4", duration_ms: 3 });
    expect(next.model_id).toBe("grok-4");
    expect(next.duration_ms).toBe(3);
  });

  it("detects MCP tools and maps skill triggers", () => {
    expect(isMcpTool({ "mcp_tool.name": "search" })).toBe(true);
    expect(mapSkillTrigger("user-slash")).toBe("slash_command");
    expect(mapSkillTrigger("other")).toBe("unknown");
  });
});

describe("payload shared adapter helpers", () => {
  it("builds lifecycle, MCP, and skill events from shared helpers", () => {
    const life = lifecycleEvents(
      "subagent_start",
      "grok-build",
      {
        sessionId: "sess-1",
        timestamp: "2026-12-26T00:00:00Z",
        subagentId: "sub-1",
        subagentType: "explore",
      },
      { workspace: ["cwd"], agentType: ["subagentType"], session: ["sessionId"] },
    );
    expect(life[0]?.agent_type).toBe("explore");
    const mcp = { session_id: "s", "mcp_tool.name": "x" };
    expect(mcpCallEvents("claude-code", mcp, "otel", "success")).toHaveLength(1);
    expect(
      skillUsageEvents(
        "grok-build",
        { sessionId: "s", "skill.name": "n", trigger: "skill_tool" },
        ["trigger"],
        ["skill_source"],
      )[0]?.skill_name,
    ).toBe("n");
  });

  it("drops schema text from a tools list", () => {
    const events = toolsListEvents("claude-code", {
      session_id: "sess-2",
      timestamp: "2026-12-26T00:00:00Z",
      tools: [{ name: "lookup", inputSchema: { body: "schema-text" } }],
    });
    expect(events[0]?.mcp_tool_name).toBe("lookup");
    expect(JSON.stringify(events)).not.toContain("schema-text");
  });
});
