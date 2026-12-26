import { NORMALIZED_EVENT_FIELDS } from "../adapters/types.js";

const METRIC_FIELDS = new Set<string>(NORMALIZED_EVENT_FIELDS);

const SENSITIVE_KEY =
  /(?:^|_)(prompt|prompts|message|messages|content|body|text|cookie|cookies|authorization|secret|password|api_key|oauth|credential|credentials)(?:_|$)|(?:^|_)(?:access_token|refresh_token|oauth_token|auth_token)$/i;

export type RedactionResult = {
  stored: Record<string, string | number | boolean | null>;
  dropped_fields: string[];
};

/** Keep metrics fields and drop prompt, skill body, and secret values. */
export function redactForStorage(payload: unknown): RedactionResult {
  if (!isPlainObject(payload)) {
    return { stored: {}, dropped_fields: [] };
  }
  const stored: Record<string, string | number | boolean | null> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(payload)) {
    if (shouldDrop(key) || !isStoredScalar(value)) {
      dropped.push(key);
      continue;
    }
    stored[key] = value;
  }
  dropped.sort();
  return { stored, dropped_fields: dropped };
}

/** Redact a payload, then pass only the metrics row to the writer. */
export async function redactThenWrite(
  payload: unknown,
  write: (row: Record<string, string | number | boolean | null>) => Promise<void>,
): Promise<RedactionResult> {
  const result = redactForStorage(payload);
  await write(result.stored);
  return result;
}

/** Format a metrics-only log line that names dropped fields and never values. */
export function formatRedactionLog(droppedFields: string[]): string {
  return `redacted_fields=${droppedFields.join(",")}`;
}

function shouldDrop(key: string): boolean {
  if (METRIC_FIELDS.has(key)) {
    return false;
  }
  return SENSITIVE_KEY.test(key) || !METRIC_FIELDS.has(key);
}

function isStoredScalar(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
