import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/config/load.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const tsxBin = join(repoRoot, "node_modules/.bin/tsx");
const cliPath = join(repoRoot, "src/cli/main.ts");
const hangMs = 4000;
const children: ChildProcess[] = [];
const tempDirs: string[] = [];

async function workspace(port: number): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-cli-stdin-"));
  tempDirs.push(dir);
  const config = {
    ...DEFAULT_CONFIG,
    storage: { sqlite_path: join(dir, "metrics.db"), turso_enabled: false },
    dashboard: { host: "127.0.0.1" as const, port },
  };
  await writeFile(join(dir, "tokenpulse.config.json"), JSON.stringify(config));
  return dir;
}

function spawnCli(args: string[], cwd: string): ChildProcess {
  const child = spawn(tsxBin, [cliPath, ...args], {
    cwd,
    env: { ...process.env, HOME: cwd },
    stdio: ["pipe", "pipe", "pipe"],
  });
  children.push(child);
  return child;
}

function collect(child: ChildProcess): { stdout: string; stderr: string } {
  const output = { stdout: "", stderr: "" };
  child.stdout?.on("data", (chunk: Buffer) => {
    output.stdout += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    output.stderr += chunk.toString("utf8");
  });
  return output;
}

async function waitForExit(child: ChildProcess): Promise<number> {
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("cli_hung_waiting_for_stdin"));
    }, hangMs);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function waitForText(
  child: ChildProcess,
  output: { stdout: string },
  needle: string,
): Promise<void> {
  const started = Date.now();
  while (!output.stdout.includes(needle)) {
    if (child.exitCode !== null) {
      throw new Error(`cli_exited_before_${needle}`);
    }
    if (Date.now() - started > hangMs) {
      throw new Error("cli_hung_waiting_for_stdin");
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 25);
    });
  }
}

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
    }
  }
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

async function runUntilExit(
  args: string[],
  port: number,
): Promise<{ code: number; stdout: string }> {
  const child = spawnCli(args, await workspace(port));
  const output = collect(child);
  return { code: await waitForExit(child), stdout: output.stdout };
}

function initializeRequest(): string {
  return `${JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "tokenpulse-test", version: "0.0.1" },
    },
  })}\n`;
}

describe("CLI help and status stdin", () => {
  it("prints help without waiting for stdin EOF", async () => {
    const result = await runUntilExit(["--help"], 18701);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("tokenpulse ingest");
  });

  it("prints status without waiting for stdin EOF", async () => {
    const result = await runUntilExit(["status"], 18702);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("input=");
  });
});

describe("CLI serve and mcp stdin", () => {
  it("starts serve without waiting for stdin EOF", async () => {
    const child = spawnCli(["serve"], await workspace(18703));
    const output = collect(child);
    await waitForText(child, output, "http://127.0.0.1:18703");
    expect(child.exitCode).toBeNull();
  });

  it("completes an MCP initialize handshake while stdin stays open", async () => {
    const child = spawnCli(["mcp"], await workspace(18704));
    const output = collect(child);
    child.stdin?.write(initializeRequest());
    await waitForText(child, output, '"id":1');
    expect(output.stdout).toContain('"result"');
    expect(output.stdout).toContain("tokenpulse");
  });
});
