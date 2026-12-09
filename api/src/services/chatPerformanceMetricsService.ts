import type { NextFunction, Request, Response } from "express";
import { dbPool } from "../config/db.js";
import { env } from "../config/env.js";

export type ChatPerformanceMetric =
  | "message_list_latency"
  | "send_latency"
  | "search_latency"
  | "thread_latency"
  | "media_latency"
  | "reaction_latency";

type MetricBucket = {
  values: number[];
  failed: number;
};

const maxSamplesPerMetric = 2000;
const maxRecentFailures = 25;
const buckets = new Map<ChatPerformanceMetric, MetricBucket>();
let activeSseClients = 0;
let sseConnectionsOpened = 0;
let sseConnectionsClosed = 0;
let totalHttpRequests = 0;
let failedHttpRequests = 0;
const httpStatusCounts = new Map<string, number>();
const httpRouteCounts = new Map<string, { total: number; failed: number }>();
const recentFailures: Array<{ method: string; route: string; status: number; duration_ms: number; at: string }> = [];

function bucketFor(metric: ChatPerformanceMetric) {
  const existing = buckets.get(metric);
  if (existing) return existing;
  const created: MetricBucket = { values: [], failed: 0 };
  buckets.set(metric, created);
  return created;
}

function percentile(values: number[], p: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[index]!.toFixed(2));
}

function isChatPath(pathname: string) {
  return (
    pathname.startsWith("/channels") ||
    pathname.startsWith("/chat") ||
    pathname.startsWith("/realtime/stream") ||
    pathname.startsWith("/dm-") ||
    pathname.startsWith("/bookmarks") ||
    pathname.startsWith("/push-subscriptions") ||
    pathname.startsWith("/mobile-push") ||
    pathname.startsWith("/users/block") ||
    pathname.startsWith("/users/blocked") ||
    pathname.startsWith("/users/report")
  );
}

function routeLabel(req: Request) {
  const path = req.path;
  if (path === "/realtime/stream") return "realtime_stream";
  if (path === "/chat/bootstrap") return "chat_bootstrap";
  if (path === "/channels") return "channels";
  if (path.includes("/messages/search")) return "messages_search";
  if (path.includes("/messages/") && path.endsWith("/thread")) return "thread";
  if (path.includes("/messages/") && path.endsWith("/reactions")) return "reactions";
  if (path.includes("/messages")) return req.query.cursor ? "older_messages" : "messages";
  if (path.includes("/media")) return "media";
  if (path.includes("/presence")) return "presence";
  if (path.includes("/attachments")) return "attachments";
  if (path.includes("/heartbeat")) return "heartbeat";
  if (path.includes("/typing")) return "typing";
  if (path.includes("/read")) return "read_receipts";
  if (path.startsWith("/dm-")) return "direct_messages";
  return "chat_other";
}

function metricHelp(name: string, help: string, type: "counter" | "gauge") {
  return [`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`];
}

function labelValue(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}

function labels(values: Record<string, string | number>) {
  const entries = Object.entries(values);
  if (!entries.length) return "";
  return `{${entries.map(([key, value]) => `${key}="${labelValue(String(value))}"`).join(",")}}`;
}

function metricLine(name: string, value: number, metricLabels: Record<string, string | number> = {}) {
  return `${name}${labels(metricLabels)} ${Number.isFinite(value) ? value : 0}`;
}

function instanceLabels(): Record<string, string> {
  return env.METRICS_INSTANCE_ID ? { instance: env.METRICS_INSTANCE_ID } : {};
}

export const chatPerformanceMetricsService = {
  record(metric: ChatPerformanceMetric, durationMs: number, ok: boolean) {
    const bucket = bucketFor(metric);
    if (ok) {
      bucket.values.push(Number(durationMs.toFixed(2)));
      if (bucket.values.length > maxSamplesPerMetric) {
        bucket.values.splice(0, bucket.values.length - maxSamplesPerMetric);
      }
    } else {
      bucket.failed += 1;
    }
  },

  observeHttpRequest(req: Request, res: Response, next: NextFunction) {
    if (!isChatPath(req.path) || req.path === "/chat/performance-metrics") {
      next();
      return;
    }

    const startedAt = performance.now();
    const label = routeLabel(req);
    res.once("finish", () => {
      const status = res.statusCode;
      const failed = status >= 400;
      const durationMs = Number((performance.now() - startedAt).toFixed(2));
      totalHttpRequests += 1;
      if (failed) failedHttpRequests += 1;
      const statusKey = String(status);
      httpStatusCounts.set(statusKey, (httpStatusCounts.get(statusKey) ?? 0) + 1);
      const route = httpRouteCounts.get(label) ?? { total: 0, failed: 0 };
      route.total += 1;
      if (failed) route.failed += 1;
      httpRouteCounts.set(label, route);
      if (failed) {
        recentFailures.unshift({ method: req.method, route: label, status, duration_ms: durationMs, at: new Date().toISOString() });
        if (recentFailures.length > maxRecentFailures) recentFailures.splice(maxRecentFailures);
      }
    });
    next();
  },

  sseOpened() {
    activeSseClients += 1;
    sseConnectionsOpened += 1;
  },

  sseClosed() {
    activeSseClients = Math.max(0, activeSseClients - 1);
    sseConnectionsClosed += 1;
  },

  async snapshot() {
    const latency = Object.fromEntries(
      [...buckets.entries()].map(([metric, bucket]) => [
        metric,
        {
          sample_count: bucket.values.length,
          failed_count: bucket.failed,
          p50_ms: percentile(bucket.values, 50),
          p95_ms: percentile(bucket.values, 95),
          p99_ms: percentile(bucket.values, 99),
          max_ms: bucket.values.length ? Number(Math.max(...bucket.values).toFixed(2)) : null
        }
      ])
    );

    return {
      latency,
      http: {
        total_requests: totalHttpRequests,
        failed_requests: failedHttpRequests,
        failure_rate: totalHttpRequests ? Number((failedHttpRequests / totalHttpRequests).toFixed(4)) : 0,
        status_counts: Object.fromEntries([...httpStatusCounts.entries()].sort(([left], [right]) => Number(left) - Number(right))),
        routes: Object.fromEntries([...httpRouteCounts.entries()].sort(([left], [right]) => left.localeCompare(right))),
        recent_failures: recentFailures
      },
      sse: {
        active_clients: activeSseClients,
        opened_total: sseConnectionsOpened,
        closed_total: sseConnectionsClosed
      },
      db_pool: {
        total_count: dbPool.totalCount,
        idle_count: dbPool.idleCount,
        waiting_count: dbPool.waitingCount
      },
      health: {
        status:
          dbPool.waitingCount > 0 || activeSseClients > 1000 || (totalHttpRequests >= 20 && failedHttpRequests / totalHttpRequests > 0.05)
            ? "watch"
            : "healthy"
      },
      sampled_at: new Date().toISOString()
    };
  },

  async prometheusExposition() {
    const snapshot = await this.snapshot();
    const baseLabels = instanceLabels();
    const lines: string[] = [];

    lines.push(...metricHelp("skillsroom_chat_latency_ms", "Chat API latency percentile samples in milliseconds.", "gauge"));
    for (const [metric, bucket] of Object.entries(snapshot.latency)) {
      for (const percentileName of ["p50_ms", "p95_ms", "p99_ms", "max_ms"] as const) {
        const value = bucket[percentileName];
        if (value !== null) {
          lines.push(metricLine("skillsroom_chat_latency_ms", value, {
            ...baseLabels,
            metric,
            percentile: percentileName.replace("_ms", "")
          }));
        }
      }
    }

    lines.push(...metricHelp("skillsroom_chat_latency_samples_total", "Chat API latency samples retained by metric.", "gauge"));
    lines.push(...metricHelp("skillsroom_chat_operation_failures_total", "Chat operation failures recorded by metric.", "counter"));
    for (const [metric, bucket] of Object.entries(snapshot.latency)) {
      lines.push(metricLine("skillsroom_chat_latency_samples_total", bucket.sample_count, { ...baseLabels, metric }));
      lines.push(metricLine("skillsroom_chat_operation_failures_total", bucket.failed_count, { ...baseLabels, metric }));
    }

    lines.push(...metricHelp("skillsroom_chat_http_requests_total", "Observed chat HTTP requests.", "counter"));
    lines.push(metricLine("skillsroom_chat_http_requests_total", snapshot.http.total_requests, baseLabels));

    lines.push(...metricHelp("skillsroom_chat_http_failed_requests_total", "Observed failed chat HTTP requests.", "counter"));
    lines.push(metricLine("skillsroom_chat_http_failed_requests_total", snapshot.http.failed_requests, baseLabels));

    lines.push(...metricHelp("skillsroom_chat_http_failure_rate", "Observed chat HTTP failure rate for this process.", "gauge"));
    lines.push(metricLine("skillsroom_chat_http_failure_rate", snapshot.http.failure_rate, baseLabels));

    lines.push(...metricHelp("skillsroom_chat_http_status_total", "Observed chat HTTP responses by status code.", "counter"));
    for (const [status, count] of Object.entries(snapshot.http.status_counts)) {
      lines.push(metricLine("skillsroom_chat_http_status_total", count, { ...baseLabels, status }));
    }

    lines.push(...metricHelp("skillsroom_chat_http_route_requests_total", "Observed chat HTTP requests by route bucket.", "counter"));
    lines.push(...metricHelp("skillsroom_chat_http_route_failed_requests_total", "Observed failed chat HTTP requests by route bucket.", "counter"));
    for (const [route, count] of Object.entries(snapshot.http.routes)) {
      lines.push(metricLine("skillsroom_chat_http_route_requests_total", count.total, { ...baseLabels, route }));
      lines.push(metricLine("skillsroom_chat_http_route_failed_requests_total", count.failed, { ...baseLabels, route }));
    }

    lines.push(...metricHelp("skillsroom_chat_sse_active_clients", "Active chat realtime SSE clients.", "gauge"));
    lines.push(metricLine("skillsroom_chat_sse_active_clients", snapshot.sse.active_clients, baseLabels));

    lines.push(...metricHelp("skillsroom_chat_sse_connections_opened_total", "Chat realtime SSE connections opened.", "counter"));
    lines.push(metricLine("skillsroom_chat_sse_connections_opened_total", snapshot.sse.opened_total, baseLabels));

    lines.push(...metricHelp("skillsroom_chat_sse_connections_closed_total", "Chat realtime SSE connections closed.", "counter"));
    lines.push(metricLine("skillsroom_chat_sse_connections_closed_total", snapshot.sse.closed_total, baseLabels));

    lines.push(...metricHelp("skillsroom_db_pool_connections", "Postgres pool connections by state.", "gauge"));
    lines.push(metricLine("skillsroom_db_pool_connections", snapshot.db_pool.total_count, { ...baseLabels, state: "total" }));
    lines.push(metricLine("skillsroom_db_pool_connections", snapshot.db_pool.idle_count, { ...baseLabels, state: "idle" }));
    lines.push(metricLine("skillsroom_db_pool_connections", snapshot.db_pool.waiting_count, { ...baseLabels, state: "waiting" }));

    lines.push(...metricHelp("skillsroom_process_uptime_seconds", "Node.js process uptime in seconds.", "gauge"));
    lines.push(metricLine("skillsroom_process_uptime_seconds", Number(process.uptime().toFixed(2)), baseLabels));

    const memory = process.memoryUsage();
    lines.push(...metricHelp("skillsroom_process_memory_bytes", "Node.js process memory usage in bytes.", "gauge"));
    for (const [state, value] of Object.entries(memory)) {
      lines.push(metricLine("skillsroom_process_memory_bytes", value, { ...baseLabels, state }));
    }

    lines.push("");
    return lines.join("\n");
  }
};

export async function measuredChatMetric<T>(metric: ChatPerformanceMetric, task: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    const result = await task();
    chatPerformanceMetricsService.record(metric, performance.now() - startedAt, true);
    return result;
  } catch (error) {
    chatPerformanceMetricsService.record(metric, performance.now() - startedAt, false);
    throw error;
  }
}
