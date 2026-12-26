import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, loadConfig } from "../../src/config/load.js";

const tempDirs: string[] = [];

async function tempRoot(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-config-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

describe("loadConfig defaults", () => {
  it("loads locked defaults when no config file exists", async () => {
    const cwd = await tempRoot();
    const homeDir = await tempRoot();
    const config = await loadConfig({ cwd, homeDir, env: {} });
    expect(config.dashboard.host).toBe("127.0.0.1");
    expect(config.privacy.store_raw_prompts).toBe(false);
    expect(config.storage.sqlite_path).toBe(DEFAULT_CONFIG.storage.sqlite_path);
    expect(config.dashboard.port).toBe(8787);
  });

  it("lets process environment override TOKENPULSE_DB_URL and TOKENPULSE_DB_AUTH_TOKEN", async () => {
    const cwd = await tempRoot();
    const homeDir = await tempRoot();
    const config = await loadConfig({
      cwd,
      homeDir,
      env: {
        TOKENPULSE_DB_URL: "libsql://metrics.example.turso.io",
        TOKENPULSE_DB_AUTH_TOKEN: "test-token-value",
      },
    });
    expect(config.storage.db_url).toBe("libsql://metrics.example.turso.io");
    expect(config.storage.db_auth_token).toBe("test-token-value");
  });
});

describe("loadConfig host and privacy", () => {
  it("rejects a dashboard host other than 127.0.0.1", async () => {
    const cwd = await tempRoot();
    const homeDir = await tempRoot();
    await writeFile(
      join(cwd, "tokenpulse.config.json"),
      JSON.stringify({
        ...DEFAULT_CONFIG,
        dashboard: { host: "0.0.0.0", port: 8787 },
      }),
    );
    await expect(loadConfig({ cwd, homeDir, env: {} })).rejects.toThrow(
      /dashboard.host/,
    );
  });

  it("rejects privacy.store_raw_prompts true in v0.1", async () => {
    const cwd = await tempRoot();
    const homeDir = await tempRoot();
    await writeFile(
      join(cwd, "tokenpulse.config.json"),
      JSON.stringify({
        ...DEFAULT_CONFIG,
        privacy: { store_raw_prompts: true },
      }),
    );
    await expect(loadConfig({ cwd, homeDir, env: {} })).rejects.toThrow(
      /store_raw_prompts/,
    );
  });
});

describe("loadConfig unknown keys", () => {
  it("rejects unknown keys including alert thresholds", async () => {
    const cwd = await tempRoot();
    const homeDir = await tempRoot();
    await writeFile(
      join(cwd, "tokenpulse.config.json"),
      JSON.stringify({
        ...DEFAULT_CONFIG,
        alerts: { token_threshold: 1000 },
      }),
    );
    await expect(loadConfig({ cwd, homeDir, env: {} })).rejects.toThrow();
  });
});

describe("loadConfig secrets", () => {
  it("ignores ~/.tokenpulse/.env unless its mode is 0600", async () => {
    const cwd = await tempRoot();
    const homeDir = await tempRoot();
    const secretDir = join(homeDir, ".tokenpulse");
    await mkdir(secretDir, { recursive: true });
    const envPath = join(secretDir, ".env");
    await writeFile(envPath, "TOKENPULSE_DB_URL=libsql://from-file.turso.io\n");
    await chmod(envPath, 0o644);
    const ignored = await loadConfig({ cwd, homeDir, env: {} });
    expect(ignored.storage.db_url).toBeUndefined();
    await chmod(envPath, 0o600);
    const loaded = await loadConfig({ cwd, homeDir, env: {} });
    expect(loaded.storage.db_url).toBe("libsql://from-file.turso.io");
  });

  it("never prints secret values during config load", async () => {
    const cwd = await tempRoot();
    const homeDir = await tempRoot();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await loadConfig({
      cwd,
      homeDir,
      env: {
        TOKENPULSE_DB_URL: "libsql://secret-host.turso.io",
        TOKENPULSE_DB_AUTH_TOKEN: "super-secret-token",
      },
    });
    const printed = [...log.mock.calls, ...error.mock.calls].flat().join(" ");
    expect(printed).not.toContain("super-secret-token");
    expect(printed).not.toContain("libsql://secret-host.turso.io");
  });
});
