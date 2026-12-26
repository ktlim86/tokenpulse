import type { MetricsSnapshot } from "../snapshot.js";

/** Visible copy shown when the metrics database has no recorded usage. */
export const DASHBOARD_EMPTY_STATE = "No metrics recorded yet.";

/** Visible copy shown when the Server-Sent Events stream drops. */
export const DASHBOARD_RECONNECT_MESSAGE = "Live updates disconnected. Reconnecting.";

const LOOPBACK_HOST = "127.0.0.1";

/** Return true only for the locked IPv4 loopback dashboard host. */
export function isLoopbackDashboardHost(host: string): boolean {
  return host === LOOPBACK_HOST;
}

/** Escape text before it is written into dashboard markup. */
export function escapeDashboardText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Return true when a snapshot has no live runs, adapters, tokens, or concurrency. */
export function isEmptySnapshot(snapshot: MetricsSnapshot): boolean {
  return (
    snapshot.live_subagent_count === 0 &&
    snapshot.running_runs.length === 0 &&
    seriesIsIdle(snapshot) &&
    snapshot.by_adapter.length === 0 &&
    tokenTotal(snapshot) === 0
  );
}

/** Render the metrics-only dashboard HTML shell with local assets. */
export function renderDashboardPage(): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    renderHead(),
    renderBody(),
    "</html>",
    "",
  ].join("\n");
}

function seriesIsIdle(snapshot: MetricsSnapshot): boolean {
  return snapshot.concurrency_series.every((bucket) => bucket.running_count === 0);
}

function tokenTotal(snapshot: MetricsSnapshot): number {
  const tokens = snapshot.tokens;
  return (
    tokens.input +
    tokens.output +
    tokens.reasoning_exact +
    tokens.reasoning_estimated +
    tokens.mcp_in +
    tokens.mcp_out +
    tokens.mcp_schema +
    tokens.skill_estimated
  );
}

function renderHead(): string {
  return [
    "<head>",
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    "<title>TokenPulse dashboard</title>",
    '<link rel="stylesheet" href="/assets/dashboard.css" />',
    "</head>",
  ].join("\n");
}

function renderBody(): string {
  return [
    "<body>",
    renderHeader(),
    "<main>",
    renderLiveSection(),
    renderDurationSection(),
    renderChartSection(),
    renderTokenSection(),
    renderAdapterSection(),
    "</main>",
    '<script src="/assets/dashboard.js"></script>',
    "</body>",
  ].join("\n");
}

function renderHeader(): string {
  return [
    "<header>",
    "<h1>TokenPulse</h1>",
    "<p>Local metrics for coding-agent token spend.</p>",
    `<p id="reconnect-banner" role="status" hidden>${DASHBOARD_RECONNECT_MESSAGE}</p>`,
    `<p id="empty-state">${DASHBOARD_EMPTY_STATE}</p>`,
    "</header>",
  ].join("\n");
}

function renderLiveSection(): string {
  return [
    '<section aria-label="Live subagent count">',
    "<h2>Live parallel subagents</h2>",
    '<p id="live-subagent-count">0</p>',
    "</section>",
  ].join("\n");
}

function renderDurationSection(): string {
  return [
    '<section aria-label="Running durations">',
    "<h2>Running durations</h2>",
    '<ul id="running-durations"></ul>',
    "</section>",
  ].join("\n");
}

function renderChartSection(): string {
  return [
    '<section aria-label="Concurrency time series">',
    "<h2>Concurrency</h2>",
    '<canvas id="concurrency-chart" width="640" height="180" role="img" aria-label="Concurrency chart"></canvas>',
    "</section>",
  ].join("\n");
}

function renderTokenSection(): string {
  return [
    '<section aria-label="Token breakdown">',
    "<h2>Token breakdown</h2>",
    '<dl id="token-breakdown"></dl>',
    "</section>",
  ].join("\n");
}

function renderAdapterSection(): string {
  return [
    '<section aria-label="Per-agent token breakdown">',
    "<h2>Per-agent tokens</h2>",
    '<div id="adapter-breakdown"></div>',
    "</section>",
  ].join("\n");
}
