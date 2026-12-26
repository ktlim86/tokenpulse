import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const adapterToggleSchema = z.object({ enabled: z.boolean() }).strict();

const fileConfigSchema = z
  .object({
    storage: z
      .object({
        sqlite_path: z.string().min(1),
        turso_enabled: z.boolean(),
      })
      .strict(),
    dashboard: z
      .object({
        host: z.literal("127.0.0.1"),
        port: z.number().int().positive(),
      })
      .strict(),
    privacy: z
      .object({
        store_raw_prompts: z.literal(false),
      })
      .strict(),
    ingest: z
      .object({
        dedup_window_ms: z.number().int().positive(),
        orphan_after_ms: z.number().int().positive(),
        jsonl_max_line_bytes: z.number().int().positive(),
      })
      .strict(),
    adapters: z
      .object({
        "grok-build": adapterToggleSchema,
        "claude-code": adapterToggleSchema,
      })
      .strict(),
  })
  .strict();

export type FileConfig = z.infer<typeof fileConfigSchema>;

export type RuntimeConfig = FileConfig & {
  storage: FileConfig["storage"] & {
    db_url?: string;
    db_auth_token?: string;
  };
};

export type LoadConfigOptions = {
  cwd?: string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
};

/** Locked v0.1 defaults used when no config file is present. */
export const DEFAULT_CONFIG: FileConfig = {
  storage: {
    sqlite_path: "~/.tokenpulse/tokenpulse.db",
    turso_enabled: false,
  },
  dashboard: {
    host: "127.0.0.1",
    port: 8787,
  },
  privacy: {
    store_raw_prompts: false,
  },
  ingest: {
    dedup_window_ms: 2000,
    orphan_after_ms: 300000,
    jsonl_max_line_bytes: 1048576,
  },
  adapters: {
    "grok-build": { enabled: true },
    "claude-code": { enabled: true },
  },
};

/** Load, merge, and strictly validate TokenPulse configuration. */
export async function loadConfig(
  options: LoadConfigOptions = {},
): Promise<RuntimeConfig> {
  const cwd = options.cwd ?? process.cwd();
  const homeDir = options.homeDir ?? homedir();
  const env = options.env ?? process.env;
  const fileConfig = await readConfigFile(cwd, homeDir);
  const fileSecrets = await readHomeEnvFile(homeDir);
  const merged = mergeSecrets(fileConfig, fileSecrets, env);
  assertTursoRequirements(merged);
  return merged;
}

async function readConfigFile(cwd: string, homeDir: string): Promise<FileConfig> {
  const workspacePath = join(cwd, "tokenpulse.config.json");
  const homePath = join(homeDir, ".tokenpulse", "config.json");
  const raw =
    (await readOptionalFile(workspacePath)) ?? (await readOptionalFile(homePath));
  if (raw === undefined) {
    return parseFileConfig(DEFAULT_CONFIG);
  }
  return parseFileConfig(JSON.parse(raw) as unknown);
}

function parseFileConfig(value: unknown): FileConfig {
  const parsed = fileConfigSchema.safeParse(value);
  if (parsed.success) {
    return parsed.data;
  }
  const issue = parsed.error.issues[0];
  const path = issue === undefined ? "config" : issue.path.join(".");
  throw new Error(`Invalid ${path}: ${issue?.message ?? "validation failed"}`);
}

async function readHomeEnvFile(
  homeDir: string,
): Promise<{ dbUrl?: string; authToken?: string }> {
  const envPath = join(homeDir, ".tokenpulse", ".env");
  const info = await statOptional(envPath);
  if (info === undefined || (info.mode & 0o777) !== 0o600) {
    return {};
  }
  const parsed = parseEnvFile(await readFile(envPath, "utf8"));
  return {
    ...(parsed["TOKENPULSE_DB_URL"] === undefined
      ? {}
      : { dbUrl: parsed["TOKENPULSE_DB_URL"] }),
    ...(parsed["TOKENPULSE_DB_AUTH_TOKEN"] === undefined
      ? {}
      : { authToken: parsed["TOKENPULSE_DB_AUTH_TOKEN"] }),
  };
}

function mergeSecrets(
  fileConfig: FileConfig,
  fileSecrets: { dbUrl?: string; authToken?: string },
  env: NodeJS.ProcessEnv,
): RuntimeConfig {
  const dbUrl = firstDefined(env["TOKENPULSE_DB_URL"], fileSecrets.dbUrl);
  const authToken = firstDefined(
    env["TOKENPULSE_DB_AUTH_TOKEN"],
    fileSecrets.authToken,
  );
  return {
    ...fileConfig,
    storage: {
      ...fileConfig.storage,
      ...(dbUrl === undefined ? {} : { db_url: dbUrl }),
      ...(authToken === undefined ? {} : { db_auth_token: authToken }),
    },
  };
}

function assertTursoRequirements(config: RuntimeConfig): void {
  if (!config.storage.turso_enabled) {
    return;
  }
  if (config.storage.db_url === undefined || config.storage.db_url.length === 0) {
    throw new Error("TOKENPULSE_DB_URL is required when storage.turso_enabled is true");
  }
  if (isRemoteUrl(config.storage.db_url) && !config.storage.db_auth_token) {
    throw new Error("TOKENPULSE_DB_AUTH_TOKEN is required for a remote Turso URL");
  }
}

function isRemoteUrl(url: string): boolean {
  return /^(libsql|https|http|wss|ws):/i.test(url);
}

function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }
    const separator = trimmed.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    values[trimmed.slice(0, separator)] = trimmed.slice(separator + 1);
  }
  return values;
}

async function readOptionalFile(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) {
      return undefined;
    }
    throw error;
  }
}

async function statOptional(path: string) {
  try {
    return await stat(path);
  } catch (error) {
    if (isNotFound(error)) {
      return undefined;
    }
    throw error;
  }
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

function firstDefined(
  primary: string | undefined,
  fallback: string | undefined,
): string | undefined {
  if (primary !== undefined && primary.length > 0) {
    return primary;
  }
  return fallback;
}
