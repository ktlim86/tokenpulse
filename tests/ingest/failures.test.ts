import type { Client } from "@libsql/client";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { grokBuildAdapter } from "../../src/adapters/grok_build.js";
import { openStorage } from "../../src/storage/client.js";
import {
  formatFailureLog,
  ingestJsonl,
  retryBusyWrite,
  splitJsonl,
} from "../../src/ingest/failures.js";

const failureDirs: string[] = [];

async function openFailureDb(): Promise<Client> {
  const root = await mkdtemp(`${tmpdir()}/tp-fail-`);
  failureDirs.push(root);
  return openStorage({
    sqlitePath: `${root}/failures.db`,
    tursoEnabled: false,
  });
}

afterEach(async () => {
  for (const root of failureDirs.splice(0)) {
    await rm(root, { force: true, recursive: true });
  }
});

function otelLine(requestId: string): string {
  return JSON.stringify({
    "event.name": "grok_code.api_request",
    "session.id": "sess-g",
    "event.timestamp": "2026-12-26T00:00:01Z",
    model: "grok-4",
    input_tokens: 4,
    output_tokens: 2,
    request_id: requestId,
  });
}

describe("ingestJsonl happy path", () => {
  it("increments rejected for a malformed line and still ingests later valid lines", async () => {
    const client = await openFailureDb();
    const text = ["{not-json", otelLine("req-ok")].join("\n");
    const result = await ingestJsonl(client, grokBuildAdapter, text, 1048576);
    expect(result.rejected).toBe(1);
    expect(result.accepted).toBe(1);
    const rows = await client.execute("SELECT COUNT(*) AS n FROM token_usage");
    expect(rows.rows[0]?.["n"]).toBe(1);
    client.close();
  });
});

describe("ingestJsonl unhappy path", () => {
  it("rejects a line longer than jsonl_max_line_bytes without parsing it", () => {
    const oversized = `{"prompt":"${"x".repeat(200)}"}`;
    const split = splitJsonl(`${oversized}\n${otelLine("req-2")}`, 180);
    expect(split.rejected).toBe(1);
    expect(split.lines).toEqual([otelLine("req-2")]);
    expect(split.parsed_oversized).toBe(false);
  });

  it("returns a visible ingest error after the SQLite busy retry budget", async () => {
    let attempts = 0;
    await expect(
      retryBusyWrite(() => {
        attempts += 1;
        return Promise.reject(new Error("SQLITE_BUSY"));
      }, 5),
    ).rejects.toMatchObject({ code: "sqlite_busy" });
    expect(attempts).toBe(5);
  });
});

describe("ingestJsonl safeguarding", () => {
  it("keeps prompt text out of failure logs", () => {
    const line = formatFailureLog({
      code: "malformed_jsonl",
      adapter_id: "grok-build",
      session_id: "sess-g",
      prompt: "do not log this prompt",
    });
    expect(line).toContain("malformed_jsonl");
    expect(line).toContain("sess-g");
    expect(line).not.toContain("do not log this prompt");
    expect(line.toLowerCase()).not.toContain("prompt");
  });
});
