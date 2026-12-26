import { describe, expect, it } from "vitest";
import {
  TokenNormalizeError,
  normalizeTokenFields,
} from "../../src/tokens/normalize.js";

describe("normalizeTokenFields exact counts", () => {
  it("keeps matching est fields NULL when exact provider counts are present", () => {
    const result = normalizeTokenFields({
      input_tokens: 20,
      output_tokens: 8,
      cache_read_tokens: 4,
      cache_creation_tokens: 2,
      est_input_tokens: 99,
      est_output_tokens: 99,
    });
    expect(result.input_tokens).toBe(20);
    expect(result.output_tokens).toBe(8);
    expect(result.est_input_tokens).toBeNull();
    expect(result.est_output_tokens).toBeNull();
    expect(result.est_skill_tokens).toBeNull();
  });

  it("sets reasoning_source to exact only when a provider reasoning count is present", () => {
    const exact = normalizeTokenFields({ reasoning_tokens: 6 });
    const missing = normalizeTokenFields({ input_tokens: 3 });
    expect(exact.reasoning_tokens).toBe(6);
    expect(exact.reasoning_source).toBe("exact");
    expect(missing.reasoning_tokens).toBeNull();
    expect(missing.reasoning_source).toBe("estimated");
  });
});

describe("normalizeTokenFields estimates and rejection", () => {
  it("leaves every est field NULL when no tokenizer measurement exists", () => {
    const result = normalizeTokenFields({
      est_input_tokens: 11,
      est_output_tokens: 7,
      est_skill_tokens: 5,
    });
    expect(result.est_input_tokens).toBeNull();
    expect(result.est_output_tokens).toBeNull();
    expect(result.est_skill_tokens).toBeNull();
  });

  it("rejects a negative token count", () => {
    expect(() => normalizeTokenFields({ input_tokens: -1 })).toThrow(
      TokenNormalizeError,
    );
    expect(() => normalizeTokenFields({ output_tokens: -4 })).toThrow(
      /invalid_token_count/,
    );
  });
});

describe("normalizeTokenFields safeguarding", () => {
  it("never reads prompt text because the input carries metrics only", () => {
    const result = normalizeTokenFields({ input_tokens: 1 });
    expect(result).not.toHaveProperty("prompt");
    expect(Object.keys(result).sort()).toEqual(
      [
        "cache_creation_tokens",
        "cache_read_tokens",
        "est_input_tokens",
        "est_output_tokens",
        "est_skill_tokens",
        "input_tokens",
        "output_tokens",
        "reasoning_source",
        "reasoning_tokens",
      ].sort(),
    );
  });
});
