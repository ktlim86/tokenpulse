import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/config/load.js";
import {
  commandReadsStdin,
  isProcessEntry,
  runCli,
  type CliIo,
} from "../../src/cli/main.js";

const tempDirs: string[] = [];

async function workspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-cli-"));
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

function grokOtel(): string {
  return JSON.stringify({
    "event.name": "grok_code.api_request",
    "session.id": "sess-g",
    "event.timestamp": "2026-12-26T00:00:01Z",
    model: "grok-4",
    input_tokens: 11,
    output_tokens: 5,
    request_id: "req-cli",
  });
}

describe("commandReadsStdin", () => {
  it("reads stdin only for ingest, hook, and status-line commands", () => {
    expect(commandReadsStdin(["ingest", "--adapter", "grok-build"])).toBe(true);
    expect(commandReadsStdin(["hook", "--adapter", "claude-code"])).toBe(true);
    expect(commandReadsStdin(["status-line"])).toBe(true);
    expect(commandReadsStdin(["statusLine"])).toBe(true);
  });

  it("does not read stdin for mcp, serve, status, help, or an empty argv", () => {
    expect(commandReadsStdin(["mcp"])).toBe(false);
    expect(commandReadsStdin(["serve"])).toBe(false);
    expect(commandReadsStdin(["status"])).toBe(false);
    expect(commandReadsStdin(["--help"])).toBe(false);
    expect(commandReadsStdin(["help"])).toBe(false);
    expect(commandReadsStdin([])).toBe(false);
  });
});

describe("isProcessEntry", () => {
  it("accepts the CLI module path and an npm-style symlink to it", async () => {
    const cliPath = fileURLToPath(new URL("../../src/cli/main.ts", import.meta.url));
    const dir = await mkdtemp(join(tmpdir(), "tokenpulse-bin-"));
    tempDirs.push(dir);
    const linkPath = join(dir, "tokenpulse");
    await symlink(cliPath, linkPath);
    expect(isProcessEntry(cliPath)).toBe(true);
    expect(isProcessEntry(linkPath)).toBe(true);
    expect(isProcessEntry(join(dir, "missing"))).toBe(false);
  });
});

describe("runCli happy path", () => {
  it("prints current totals from the database for tokenpulse status", async () => {
    const cwd = await workspace();
    const ingestIo = captureIo(grokOtel());
    await runCli(["ingest", "--adapter", "grok-build"], {
      cwd,
      homeDir: cwd,
      env: {},
      io: ingestIo,
    });
    const statusIo = captureIo("");
    const code = await runCli(["status"], {
      cwd,
      homeDir: cwd,
      env: {},
      io: statusIo,
    });
    expect(code).toBe(0);
    expect(statusIo.stdoutText).toContain("input=11");
    expect(statusIo.stdoutText).toContain("output=5");
  });

  it("reads stdin JSON and prints accepted, deduped, and rejected counts", async () => {
    const cwd = await workspace();
    const io = captureIo(grokOtel());
    const code = await runCli(["ingest", "--adapter", "grok-build"], {
      cwd,
      homeDir: cwd,
      env: {},
      io,
    });
    expect(code).toBe(0);
    expect(JSON.parse(io.stdoutText)).toEqual({
      accepted: 1,
      deduped: 0,
      rejected: 0,
    });
  });
});

describe("runCli unhappy path", () => {
  it("exits 2 for an unknown adapter", async () => {
    const cwd = await workspace();
    const io = captureIo("{}");
    const code = await runCli(["ingest", "--adapter", "not-an-adapter"], {
      cwd,
      homeDir: cwd,
      env: {},
      io,
    });
    expect(code).toBe(2);
    expect(io.stderrText).toContain("unknown_adapter");
  });

  it("exits 0 from tokenpulse hook after a parse failure", async () => {
    const cwd = await workspace();
    const io = captureIo("{not-json");
    const code = await runCli(["hook", "--adapter", "grok-build"], {
      cwd,
      homeDir: cwd,
      env: {},
      io,
    });
    expect(code).toBe(0);
    expect(io.stdoutText).toBe("");
  });
});

describe("runCli safeguarding", () => {
  it("never prints secret environment values in help or errors", async () => {
    const cwd = await workspace();
    const secret = "super-secret-token-value";
    const helpIo = captureIo("");
    await runCli(["--help"], {
      cwd,
      homeDir: cwd,
      env: { TOKENPULSE_DB_AUTH_TOKEN: secret },
      io: helpIo,
    });
    const errorIo = captureIo("{}");
    await runCli(["ingest", "--adapter", "missing"], {
      cwd,
      homeDir: cwd,
      env: { TOKENPULSE_DB_AUTH_TOKEN: secret },
      io: errorIo,
    });
    expect(helpIo.stdoutText + helpIo.stderrText).not.toContain(secret);
    expect(errorIo.stdoutText + errorIo.stderrText).not.toContain(secret);
    expect(helpIo.stdoutText).toContain("ingest");
    expect(helpIo.stdoutText).toContain("status");
  });
});
