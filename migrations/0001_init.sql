CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  adapter_id TEXT NOT NULL,
  host_kind TEXT NOT NULL,
  workspace_root TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  model_id TEXT
);

CREATE TABLE IF NOT EXISTS agent_runs (
  run_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  parent_run_id TEXT,
  adapter_id TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  agent_type TEXT,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  duration_ms INTEGER,
  FOREIGN KEY (session_id) REFERENCES sessions(session_id)
);

CREATE TABLE IF NOT EXISTS token_usage (
  usage_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  adapter_id TEXT NOT NULL,
  source_channel TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  model_id TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  reasoning_tokens INTEGER,
  cache_read_tokens INTEGER,
  cache_creation_tokens INTEGER,
  reasoning_source TEXT NOT NULL,
  est_input_tokens INTEGER,
  est_output_tokens INTEGER,
  est_skill_tokens INTEGER,
  skill_name TEXT,
  request_id TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions(session_id),
  FOREIGN KEY (run_id) REFERENCES agent_runs(run_id)
);

CREATE TABLE IF NOT EXISTS mcp_calls (
  call_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  adapter_id TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  mcp_server_name TEXT,
  mcp_tool_name TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  schema_overhead_tokens INTEGER,
  tokens_source TEXT NOT NULL,
  duration_ms INTEGER,
  outcome TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions(session_id),
  FOREIGN KEY (run_id) REFERENCES agent_runs(run_id)
);

CREATE TABLE IF NOT EXISTS skill_usages (
  skill_usage_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  adapter_id TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  trigger TEXT,
  est_skill_tokens INTEGER,
  skill_source TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions(session_id),
  FOREIGN KEY (run_id) REFERENCES agent_runs(run_id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_adapter_started ON sessions (adapter_id, started_at);
CREATE INDEX IF NOT EXISTS idx_agent_runs_session_status ON agent_runs (session_id, status);
CREATE INDEX IF NOT EXISTS idx_agent_runs_parent ON agent_runs (parent_run_id);
CREATE INDEX IF NOT EXISTS idx_token_usage_session_time ON token_usage (session_id, observed_at);
CREATE INDEX IF NOT EXISTS idx_token_usage_run ON token_usage (run_id);
CREATE INDEX IF NOT EXISTS idx_mcp_calls_session_time ON mcp_calls (session_id, observed_at);
CREATE INDEX IF NOT EXISTS idx_skill_usages_session_time ON skill_usages (session_id, observed_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_token_usage_request ON token_usage (adapter_id, request_id) WHERE request_id IS NOT NULL;
