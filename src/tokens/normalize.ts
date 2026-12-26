export type TokenCountInput = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  reasoning_tokens?: number | null;
  cache_read_tokens?: number | null;
  cache_creation_tokens?: number | null;
  est_input_tokens?: number | null;
  est_output_tokens?: number | null;
  est_skill_tokens?: number | null;
};

export type NormalizedTokenFields = {
  input_tokens: number | null;
  output_tokens: number | null;
  reasoning_tokens: number | null;
  cache_read_tokens: number | null;
  cache_creation_tokens: number | null;
  reasoning_source: "exact" | "estimated";
  est_input_tokens: null;
  est_output_tokens: null;
  est_skill_tokens: null;
};

/** Named error when a token count is negative or not an integer. */
export class TokenNormalizeError extends Error {
  readonly code = "invalid_token_count";

  constructor(field: string) {
    super(`invalid_token_count: ${field}`);
    this.name = "TokenNormalizeError";
  }
}

/** Keep exact provider counts and leave unmeasured estimates NULL. */
export function normalizeTokenFields(input: TokenCountInput): NormalizedTokenFields {
  const exact = readExactCounts(input);
  return {
    ...exact,
    reasoning_source: exact.reasoning_tokens === null ? "estimated" : "exact",
    est_input_tokens: null,
    est_output_tokens: null,
    est_skill_tokens: null,
  };
}

function readExactCounts(
  input: TokenCountInput,
): Omit<
  NormalizedTokenFields,
  "reasoning_source" | "est_input_tokens" | "est_output_tokens" | "est_skill_tokens"
> {
  return {
    input_tokens: readCount(input.input_tokens, "input_tokens"),
    output_tokens: readCount(input.output_tokens, "output_tokens"),
    reasoning_tokens: readCount(input.reasoning_tokens, "reasoning_tokens"),
    cache_read_tokens: readCount(input.cache_read_tokens, "cache_read_tokens"),
    cache_creation_tokens: readCount(
      input.cache_creation_tokens,
      "cache_creation_tokens",
    ),
  };
}

function readCount(value: number | null | undefined, field: string): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new TokenNormalizeError(field);
  }
  return value;
}
