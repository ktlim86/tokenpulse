import { describe, expect, it, vi } from "vitest";
import {
  formatRedactionLog,
  redactForStorage,
  redactThenWrite,
} from "../../src/privacy/redact.js";

describe("redactForStorage metrics", () => {
  it("keeps usage numbers and drops message text", () => {
    const result = redactForStorage({
      input_tokens: 20,
      output_tokens: 8,
      reasoning_tokens: 3,
      message: "please write a poem",
      content: "function secret() {}",
    });
    expect(result.stored).toEqual({
      input_tokens: 20,
      output_tokens: 8,
      reasoning_tokens: 3,
    });
    expect(result.dropped_fields).toEqual(["content", "message"]);
  });

  it("keeps skill_name and drops SKILL.md body text", () => {
    const result = redactForStorage({
      skill_name: "write-clean-codes",
      skill_body: "# Write clean codes\nfull markdown",
      body: "full markdown",
    });
    expect(result.stored).toEqual({ skill_name: "write-clean-codes" });
    expect(result.stored).not.toHaveProperty("skill_body");
    expect(result.stored).not.toHaveProperty("body");
  });
});

describe("redactForStorage rejection", () => {
  it("stores no text fields when the payload is only prompt text", () => {
    const result = redactForStorage({
      prompt: "user prompt",
      text: "assistant reply",
    });
    expect(result.stored).toEqual({});
    expect(
      Object.values(result.stored).every((value) => typeof value !== "string"),
    ).toBe(true);
  });

  it("drops keys named like tokens, cookies, or authorization headers", () => {
    const result = redactForStorage({
      input_tokens: 4,
      access_token: "tok_live",
      cookie: "sid=abc",
      authorization: "Bearer abc",
      api_key: "k",
      oauth_token: "o",
    });
    expect(result.stored).toEqual({ input_tokens: 4 });
    expect(result.dropped_fields).toEqual(
      ["access_token", "api_key", "authorization", "cookie", "oauth_token"].sort(),
    );
  });
});

describe("redactThenWrite", () => {
  it("runs redaction before any database write", async () => {
    const writes: unknown[] = [];
    await redactThenWrite({ input_tokens: 1, prompt: "do not store" }, (row) => {
      writes.push(row);
      return Promise.resolve();
    });
    expect(writes).toEqual([{ input_tokens: 1 }]);
  });

  it("logs dropped field names only, never values", () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const result = redactForStorage({
      input_tokens: 9,
      prompt: "never log this prompt",
      authorization: "Bearer never-log",
    });
    const line = formatRedactionLog(result.dropped_fields);
    expect(line).toContain("prompt");
    expect(line).toContain("authorization");
    expect(line).not.toContain("never log this prompt");
    expect(line).not.toContain("Bearer never-log");
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
