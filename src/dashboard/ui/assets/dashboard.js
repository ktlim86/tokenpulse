const LOOPBACK_HOST = "127.0.0.1";
const EMPTY_STATE = "No metrics recorded yet.";
const RECONNECT_MESSAGE = "Live updates disconnected. Reconnecting.";
const TOKEN_FIELDS = [
  ["input", "Input"],
  ["output", "Output"],
  ["reasoning_exact", "Thinking exact"],
  ["reasoning_estimated", "Thinking estimated"],
  ["mcp_in", "MCP in"],
  ["mcp_out", "MCP out"],
  ["mcp_schema", "MCP schema"],
  ["skill_estimated", "Skill estimated"],
];

let latestSnapshot = null;

function startDashboard() {
  if (location.hostname !== LOOPBACK_HOST) {
    document.body.replaceChildren(loopbackNotice());
    return;
  }
  bindStaticCopy();
  void loadSnapshot();
  connectEvents();
  window.setInterval(tickDurations, 1000);
}

function loopbackNotice() {
  const notice = document.createElement("p");
  notice.textContent = "Dashboard is available only on 127.0.0.1.";
  return notice;
}

function bindStaticCopy() {
  const empty = document.getElementById("empty-state");
  const banner = document.getElementById("reconnect-banner");
  if (empty !== null) {
    empty.textContent = EMPTY_STATE;
  }
  if (banner !== null) {
    banner.textContent = RECONNECT_MESSAGE;
  }
}

async function loadSnapshot() {
  try {
    const response = await fetch("/api/snapshot");
    if (!response.ok) {
      showReconnect();
      return;
    }
    applySnapshot(await response.json());
  } catch {
    showReconnect();
  }
}

function connectEvents() {
  const source = new EventSource("/api/events");
  source.addEventListener("metrics", (event) => {
    hideReconnect();
    applySnapshot(JSON.parse(event.data));
  });
  source.addEventListener("error", () => {
    showReconnect();
  });
}

function applySnapshot(snapshot) {
  latestSnapshot = snapshot;
  setText("live-subagent-count", String(snapshot.live_subagent_count ?? 0));
  renderDurations(snapshot.running_runs ?? []);
  renderTokens(snapshot.tokens ?? {});
  renderAdapters(snapshot.by_adapter ?? []);
  drawChart(snapshot.concurrency_series ?? []);
  toggleEmpty(isEmptySnapshot(snapshot));
}

function isEmptySnapshot(snapshot) {
  const tokens = snapshot.tokens ?? {};
  const tokenSum = TOKEN_FIELDS.reduce(
    (sum, field) => sum + Number(tokens[field[0]] ?? 0),
    0,
  );
  return (
    Number(snapshot.live_subagent_count ?? 0) === 0 &&
    (snapshot.running_runs ?? []).length === 0 &&
    seriesIsIdle(snapshot.concurrency_series ?? []) &&
    (snapshot.by_adapter ?? []).length === 0 &&
    tokenSum === 0
  );
}

function seriesIsIdle(series) {
  return series.every((bucket) => Number(bucket.running_count ?? 0) === 0);
}

function renderDurations(runs) {
  const list = document.getElementById("running-durations");
  if (list === null) {
    return;
  }
  list.replaceChildren();
  for (const run of runs) {
    list.append(durationItem(run));
  }
}

function durationItem(run) {
  const item = document.createElement("li");
  item.dataset.startedAt = String(run.started_at ?? "");
  item.dataset.liveDurationMs = String(run.live_duration_ms ?? 0);
  item.textContent = durationLabel(run);
  return item;
}

function durationLabel(run) {
  const adapter = String(run.adapter_id ?? "unknown");
  const role = String(run.agent_type ?? "run");
  const duration = formatDuration(currentDurationMs(run));
  return `${adapter} ${role} ${duration}`;
}

function currentDurationMs(run) {
  const started = Date.parse(String(run.started_at ?? ""));
  if (Number.isNaN(started)) {
    return Number(run.live_duration_ms ?? 0);
  }
  return Math.max(0, Date.now() - started);
}

function tickDurations() {
  if (latestSnapshot === null) {
    return;
  }
  renderDurations(latestSnapshot.running_runs ?? []);
}

function formatDuration(durationMs) {
  const totalSeconds = Math.floor(Number(durationMs) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${String(seconds)}s`;
  }
  return `${String(minutes)}m ${String(seconds).padStart(2, "0")}s`;
}

function renderTokens(tokens) {
  const list = document.getElementById("token-breakdown");
  if (list === null) {
    return;
  }
  list.replaceChildren();
  for (const field of TOKEN_FIELDS) {
    appendDefinition(list, field[1], String(tokens[field[0]] ?? 0));
  }
}

function renderAdapters(adapters) {
  const root = document.getElementById("adapter-breakdown");
  if (root === null) {
    return;
  }
  root.replaceChildren();
  for (const adapter of adapters) {
    root.append(adapterCard(adapter));
  }
}

function adapterCard(adapter) {
  const card = document.createElement("article");
  card.className = "adapter-card";
  const title = document.createElement("h3");
  title.textContent = String(adapter.adapter_id ?? "unknown");
  const list = document.createElement("dl");
  for (const field of TOKEN_FIELDS) {
    appendDefinition(list, field[1], String(adapter[field[0]] ?? 0));
  }
  card.append(title, list);
  return card;
}

function appendDefinition(list, label, value) {
  const term = document.createElement("dt");
  const detail = document.createElement("dd");
  term.textContent = label;
  detail.textContent = value;
  list.append(term, detail);
}

function drawChart(series) {
  const canvas = document.getElementById("concurrency-chart");
  if (!(canvas instanceof HTMLCanvasElement)) {
    return;
  }
  const context = canvas.getContext("2d");
  if (context === null) {
    return;
  }
  paintChart(context, canvas, series);
}

function paintChart(context, canvas, series) {
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (series.length === 0) {
    return;
  }
  const maxCount = Math.max(
    1,
    ...series.map((bucket) => Number(bucket.running_count ?? 0)),
  );
  const barWidth = canvas.width / series.length;
  series.forEach((bucket, index) => {
    const count = Number(bucket.running_count ?? 0);
    const height = (count / maxCount) * (canvas.height - 8);
    context.fillStyle = "#38bdf8";
    context.fillRect(
      index * barWidth + 1,
      canvas.height - height,
      Math.max(1, barWidth - 2),
      height,
    );
  });
}

function toggleEmpty(isEmpty) {
  const empty = document.getElementById("empty-state");
  if (empty !== null) {
    empty.hidden = !isEmpty;
  }
}

function showReconnect() {
  const banner = document.getElementById("reconnect-banner");
  if (banner !== null) {
    banner.hidden = false;
  }
}

function hideReconnect() {
  const banner = document.getElementById("reconnect-banner");
  if (banner !== null) {
    banner.hidden = true;
  }
}

function setText(id, value) {
  const node = document.getElementById(id);
  if (node !== null) {
    node.textContent = value;
  }
}

startDashboard();
