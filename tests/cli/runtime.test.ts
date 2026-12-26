import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/config/load.js";
import type { CliIo } from "../../src/cli/main.js";
import { runMcp, runServe } from "../../src/cli/runtime.js";

const tempDirs: string[] = [];

async function workspace(port: number): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-runtime-"));
  tempDirs.push(dir);
  const config = {
    ...DEFAULT_CONFIG,
    storage: { sqlite_path: join(dir, "metrics.db"), turso_enabled: false },
    dashboard: { host: "127.0.0.1" as const, port },
  };
  await writeFile(join(dir, "tokenpulse.config.json"), JSON.stringify(config));
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

function captureIo(): CliIo & { stdoutText: string; stderrText: string } {
  const io = {
    stdin: "",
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

describe("runServe happy path", () => {
  it("starts the dashboard on 127.0.0.1 and prints the loopback URL", async () => {
    const cwd = await workspace(18787);
    const io = captureIo();
    const code = await runServe({
      cwd,
      homeDir: cwd,
      env: {},
      holdOpen: false,
      io,
    });
    expect(code).toBe(0);
    expect(io.stdoutText).toContain("http://127.0.0.1:");
  });
});

describe("runMcp happy path", () => {
  it("opens storage for the MCP command without writing prompt text", async () => {
    const cwd = await workspace(8787);
    const io = captureIo();
    const code = await runMcp({
      cwd,
      homeDir: cwd,
      env: {},
      holdOpen: false,
      io,
    });
    expect(code).toBe(0);
    expect(io.stdoutText + io.stderrText).not.toContain("prompt");
  });
});
