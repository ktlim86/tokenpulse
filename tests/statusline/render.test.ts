import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/config/load.js";
import { runCli, type CliIo } from "../../src/cli/main.js";
import {
  UNAVAILABLE_STATUS_LINE,
  parseStatusLineStdin,
  renderStatusLine,
} from "../../src/statusline/render.js";

const tempDirs: string[] = [];

async function workspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-statusline-"));
  tempDirs.push(dir);
  const config = {
    ...DEFAULT_CONFIG,
    storage: { sqlite_path: join(dir, "metrics.db"), turso_enabled: false },
  };
  await writeFile(join(dir, "tokenpulse.config.json"), JSON.stringify(config));
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

function captureIo(stdin: string): CliIo & { stdoutText: string; stderrText: string } {
  const io = {
    stdin,
    stdoutText: "",
    stderrText: "",
    stdout: {
      write(chunk: string) {
        io.stdoutText += chunk;
      },
    },
    stderr: {
      write(chunk: string) {
        io.stderrText += chunk;
      },
    },
  };
  return io;
}

async function ingestAndRead(cwd: string, command: string): Promise<string> {
  await runCli(["ingest", "--adapter", "grok-build"], {
    cwd,
    homeDir: cwd,
    env: {},
    io: captureIo(grokOtel()),
  });
  const io = captureIo("{}");
  await runCli([command], { cwd, homeDir: cwd, env: {}, io });
  return io.stdoutText.trim();
}

function grokOtel(): string {
  return JSON.stringify({
    "event.name": "grok_code.api_request",
    "session.id": "sess-g",
    "event.timestamp": "2026-12-26T00:00:01Z",
    model: "grok-4",
    input_tokens: 11,
    output_tokens: 5,
    reasoning_tokens: 2,
    request_id: "req-statusline",
  });
}

describe("renderStatusLine happy path", () => {
  it("prints one line with input, output, reasoning, and live subagent count", () => {
    expect(
      renderStatusLine({
        input: 11,
        output: 5,
        reasoning: 2,
        live_subagents: 1,
      }),
    ).toBe("input=11 output=5 reasoning=2 live_subagents=1");
  });

  it("prints the same Grok Build metrics from the CLI status-line command", async () => {
    expect(await ingestAndRead(await workspace(), "status-line")).toBe(
      "input=11 output=5 reasoning=2 live_subagents=0",
    );
  });

  it("prints the same Claude Code metrics from the CLI statusLine command", async () => {
    expect(await ingestAndRead(await workspace(), "statusLine")).toBe(
      "input=11 output=5 reasoning=2 live_subagents=0",
    );
  });
});

describe("renderStatusLine unhappy path", () => {
  it("prints a short unavailable marker when the database file is missing", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "tokenpulse-statusline-missing-"));
    tempDirs.push(cwd);
    const config = {
      ...DEFAULT_CONFIG,
      storage: { sqlite_path: join(cwd, "missing.db"), turso_enabled: false },
    };
    await writeFile(join(cwd, "tokenpulse.config.json"), JSON.stringify(config));
    const io = captureIo("{}");
    const code = await runCli(["status-line"], {
      cwd,
      homeDir: cwd,
      env: {},
      io,
    });
    expect(code).toBe(0);
    expect(io.stdoutText.trim()).toBe(UNAVAILABLE_STATUS_LINE);
  });

  it("still prints stored totals when status-line stdin is malformed", async () => {
    const cwd = await workspace();
    await ingestAndRead(cwd, "status-line");
    expect(parseStatusLineStdin("{not-json").malformed).toBe(true);
    const io = captureIo("{not-json");
    const code = await runCli(["status-line"], {
      cwd,
      homeDir: cwd,
      env: {},
      io,
    });
    expect(code).toBe(0);
    expect(io.stdoutText.trim()).toBe("input=11 output=5 reasoning=2 live_subagents=0");
  });
});

describe("renderStatusLine safeguarding", () => {
  it("does not write hook stdin prompt fields to disk", async () => {
    const cwd = await workspace();
    await ingestAndRead(cwd, "status-line");
    const prompt = "secret status-line prompt body";
    const io = captureIo(JSON.stringify({ prompt, hook_event_name: "Status" }));
    await runCli(["status-line"], { cwd, homeDir: cwd, env: {}, io });
    const names = await readdir(cwd);
    const bodies = await Promise.all(
      names
        .filter((name) => name.endsWith(".json") || name.endsWith(".txt"))
        .map((name) => readFile(join(cwd, name), "utf8")),
    );
    expect(io.stdoutText).not.toContain(prompt);
    expect(bodies.join("\n")).not.toContain(prompt);
  });
});
