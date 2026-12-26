import type { Client } from "@libsql/client";
import type { AgentAdapter, NormalizedEvent } from "../adapters/types.js";
import { applyEvents, type ApplyResult } from "./apply.js";

export type JsonlSplit = {
  lines: string[];
  rejected: number;
  parsed_oversized: boolean;
};

export type FailureLogInput = {
  code: string;
  adapter_id?: string;
  session_id?: string;
  prompt?: string;
};

const BUSY_ATTEMPTS = 5;

/** Named error returned after the SQLite busy retry budget is exhausted. */
export class SqliteBusyError extends Error {
  readonly code = "sqlite_busy";

  constructor() {
    super("sqlite_busy");
    this.name = "SqliteBusyError";
  }
}

/** Split JSONL, rejecting oversized lines without parsing them. */
export function splitJsonl(text: string, maxLineBytes: number): JsonlSplit {
  const lines: string[] = [];
  let rejected = 0;
  for (const line of text.split("\n")) {
    if (line.length === 0) {
      continue;
    }
    if (Buffer.byteLength(line, "utf8") > maxLineBytes) {
      rejected += 1;
      continue;
    }
    lines.push(line);
  }
  return { lines, rejected, parsed_oversized: false };
}

/** Ingest JSONL through an adapter, counting malformed lines as rejected. */
export async function ingestJsonl(
  client: Client,
  adapter: AgentAdapter,
  text: string,
  maxLineBytes: number,
): Promise<ApplyResult> {
  const split = splitJsonl(text, maxLineBytes);
  const events: NormalizedEvent[] = [];
  let rejected = split.rejected;
  for (const line of split.lines) {
    const parsed = parseAdapterLine(adapter, line);
    if (parsed === undefined) {
      rejected += 1;
      continue;
    }
    events.push(...parsed);
  }
  const applied = await applyEvents(client, events);
  return { ...applied, rejected: applied.rejected + rejected };
}

/** Retry a busy SQLite write, then raise a visible sqlite_busy error. */
export async function retryBusyWrite<T>(
  write: () => Promise<T>,
  attempts: number = BUSY_ATTEMPTS,
): Promise<T> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await write();
    } catch (error) {
      if (!isBusyError(error)) {
        throw error;
      }
    }
  }
  throw new SqliteBusyError();
}

/** Format a metrics-only failure log that never includes prompt text. */
export function formatFailureLog(input: FailureLogInput): string {
  const parts = [`code=${input.code}`];
  if (input.adapter_id !== undefined) {
    parts.push(`adapter_id=${input.adapter_id}`);
  }
  if (input.session_id !== undefined) {
    parts.push(`session_id=${input.session_id}`);
  }
  return parts.join(" ");
}

function parseAdapterLine(
  adapter: AgentAdapter,
  line: string,
): NormalizedEvent[] | undefined {
  let payload: unknown;
  try {
    payload = JSON.parse(line) as unknown;
  } catch {
    return undefined;
  }
  const otel = adapter.parseOtel(payload);
  if (otel.length > 0) {
    return otel;
  }
  const hook = adapter.parseHook(payload);
  if (hook.length > 0) {
    return hook;
  }
  return adapter.parseTranscriptLine(line);
}

function isBusyError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const code = "code" in error ? error.code : undefined;
  const message = error instanceof Error ? error.message : "";
  return code === "SQLITE_BUSY" || message.includes("SQLITE_BUSY");
}
