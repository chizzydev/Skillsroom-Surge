import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { dbPool } from "../config/db.js";
import { createDevAccessToken } from "../services/devAuthTokenService.js";

type Metric = { label: string; ms: number; ok: boolean; status?: number; error?: string };
type LoadUser = { id: string; email: string; role: "player" | "owner" | "moderator"; token: string };
type WarmupResult = {
  messageIds: string[];
  olderCursor: string | null;
  threadMessageId: string | null;
};

const apiBaseUrl = (process.env.CHAT_LOAD_API_BASE_URL ?? "http://localhost:4100").replace(/\/$/, "");
const channelSlug = process.env.CHAT_LOAD_CHANNEL_SLUG ?? "chat_load_lab";
const userCount = Number(process.env.CHAT_LOAD_USERS ?? 20);
const durationMs = Number(process.env.CHAT_LOAD_DURATION_MS ?? 30_000);
const concurrency = Number(process.env.CHAT_LOAD_CONCURRENCY ?? 8);
const sseClients = Number(process.env.CHAT_LOAD_SSE_CLIENTS ?? 4);
const reportDir = process.env.CHAT_LOAD_REPORT_DIR ?? path.join(process.cwd(), "docs", "load-tests");
const requestTimeoutMs = Number(process.env.CHAT_LOAD_REQUEST_TIMEOUT_MS ?? 10_000);
const sendEvery = Number(process.env.CHAT_LOAD_SEND_EVERY ?? 12);
const reactionEvery = Number(process.env.CHAT_LOAD_REACTION_EVERY ?? 5);
const typingEvery = Number(process.env.CHAT_LOAD_TYPING_EVERY ?? 9);
const expectedMessageScale = Number(process.env.CHAT_LOAD_EXPECTED_MESSAGES ?? 5000);
const sseReconnectCycles = Number(process.env.CHAT_LOAD_SSE_RECONNECT_CYCLES ?? 3);
const sseReconnectHoldMs = Number(process.env.CHAT_LOAD_SSE_RECONNECT_HOLD_MS ?? 900);
const sseReconnectPauseMs = Number(process.env.CHAT_LOAD_SSE_RECONNECT_PAUSE_MS ?? 500);
const maxFailedRequests = Number(process.env.CHAT_LOAD_MAX_FAILED_REQUESTS ?? 0);
const mutationPressure = process.env.CHAT_LOAD_MUTATION_PRESSURE ?? "on";

function userId(index: number) {
  return `chat-load-user-${String(index).padStart(3, "0")}`;
}

function percentile(values: number[], p: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[index]!.toFixed(2));
}

function summarize(label: string, metrics: Metric[]) {
  const scoped = metrics.filter((metric) => metric.label === label);
  const ok = scoped.filter((metric) => metric.ok);
  const failed = scoped.length - ok.length;
  const values = ok.map((metric) => metric.ms);
  return {
    label,
    count: scoped.length,
    ok: ok.length,
    failed,
    p50_ms: percentile(values, 50),
    p95_ms: percentile(values, 95),
    p99_ms: percentile(values, 99),
    max_ms: values.length ? Number(Math.max(...values).toFixed(2)) : null
  };
}

function allowMutationPressure() {
  return mutationPressure !== "off";
}

async function apiRequest<T>(user: LoadUser, method: string, pathname: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const response = await fetch(`${apiBaseUrl}${pathname}`, {
      method,
      headers: {
        authorization: `Bearer ${user.token}`,
        "content-type": "application/json",
        "user-agent": "skillsroom-chat-load-harness/1.0"
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal
    });
    const text = await response.text();
    let parsed: unknown = null;
    if (text) parsed = JSON.parse(text);
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 240)}`);
    return parsed as T;
  } finally {
    clearTimeout(timeout);
  }
}

async function timed<T>(metrics: Metric[], label: string, task: () => Promise<T>) {
  const started = performance.now();
  try {
    const result = await task();
    metrics.push({ label, ok: true, ms: performance.now() - started });
    return result;
  } catch (error) {
    metrics.push({ label, ok: false, ms: performance.now() - started, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

function createUsers() {
  return Array.from({ length: userCount }, (_, index): LoadUser => {
    const ordinal = index + 1;
    const role = ordinal === 1 ? "owner" : ordinal <= 4 ? "moderator" : "player";
    const id = userId(ordinal);
    return {
      id,
      email: `chat-load-${ordinal}@skillsroom.local`,
      role,
      token: createDevAccessToken({ id, email: `chat-load-${ordinal}@skillsroom.local`, role, ttlSeconds: 60 * 60 })
    };
  });
}

async function openSse(user: LoadUser, metrics: Metric[], signal: AbortSignal) {
  const started = performance.now();
  let events = 0;
  try {
    const response = await fetch(`${apiBaseUrl}/community/realtime/stream?limit=100`, {
      headers: { authorization: `Bearer ${user.token}`, accept: "text/event-stream" },
      signal
    });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    while (!signal.aborted) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const text = decoder.decode(chunk.value, { stream: true });
      events += (text.match(/^event: realtime-event/gm) ?? []).length;
    }
  } catch (error) {
    if (!signal.aborted) metrics.push({ label: "sse_stream", ok: false, ms: performance.now() - started, error: error instanceof Error ? error.message : String(error) });
    return;
  }
  metrics.push({ label: "sse_stream", ok: true, ms: performance.now() - started, status: events });
}

async function exerciseSseReconnect(user: LoadUser, metrics: Metric[]) {
  for (let cycle = 0; cycle < sseReconnectCycles; cycle += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), sseReconnectHoldMs);
    await timed(metrics, "sse_reconnect_cycle", async () => {
      try {
        const response = await fetch(`${apiBaseUrl}/community/realtime/stream?limit=20`, {
          headers: { authorization: `Bearer ${user.token}`, accept: "text/event-stream" },
          signal: controller.signal
        });
        if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
        const reader = response.body.getReader();
        await reader.read();
        controller.abort();
        await reader.cancel().catch(() => undefined);
      } catch (error) {
        if (!(error instanceof Error) || error.name !== "AbortError") throw error;
      }
    });
    clearTimeout(timeout);
    await new Promise((resolve) => setTimeout(resolve, sseReconnectPauseMs));
  }
}

async function fixtureMessageCount() {
  const result = await dbPool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM chat_messages msg
     INNER JOIN chat_channels c ON c.id = msg.channel_id
     WHERE c.slug = $1 AND msg.metadata->>'fixture' = 'chat-heavy'`,
    [channelSlug]
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function warmup(users: LoadUser[], metrics: Metric[]): Promise<WarmupResult> {
  const first = users[0]!;
  await timed(metrics, "health", () => fetch(`${apiBaseUrl}/health`).then(async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }));
  await timed(metrics, "channels", () => apiRequest(first, "GET", "/community/channels"));
  const messages = await timed<{ data?: { messages?: Array<{ id: string; thread_reply_count?: number }>; page_info?: { older_cursor?: string | null } } }>(metrics, "messages_list", () =>
    apiRequest(first, "GET", `/community/channels/${channelSlug}/messages?limit=80`)
  );
  const rows = messages?.data?.messages ?? [];
  return {
    messageIds: rows.map((message) => message.id),
    olderCursor: messages?.data?.page_info?.older_cursor ?? null,
    threadMessageId: rows.find((message) => (message.thread_reply_count ?? 0) > 0)?.id ?? rows[0]?.id ?? null
  };
}

async function worker(workerIndex: number, users: LoadUser[], metrics: Metric[], stopAt: number, warmupResult: WarmupResult) {
  let iteration = 0;
  while (Date.now() < stopAt) {
    const user = users[(workerIndex + iteration) % users.length]!;
    const action = iteration % 10;
    if (action <= 2) {
      await timed(metrics, "messages_list", () => apiRequest(user, "GET", `/community/channels/${channelSlug}/messages?limit=80&view=list`));
    } else if (action <= 4) {
      await timed(metrics, "channels", () => apiRequest(user, "GET", "/community/channels"));
    } else if (action === 5) {
      await timed(metrics, "search", () => apiRequest(user, "GET", `/community/channels/${channelSlug}/messages/search?q=Skillsroom&limit=30`));
    } else if (action === 6) {
      await timed(metrics, "media", () => apiRequest(user, "GET", `/community/channels/${channelSlug}/media?limit=30`));
    } else if (action === 7 && warmupResult.messageIds.length && allowMutationPressure()) {
      const messageId = warmupResult.messageIds[(workerIndex + iteration) % warmupResult.messageIds.length]!;
      await timed(metrics, "reaction", () => apiRequest(user, "POST", `/community/channels/${channelSlug}/messages/${messageId}/reactions`, { reaction: "gg" }));
    } else if (action === 8 && warmupResult.olderCursor) {
      await timed(metrics, "older_messages", () => apiRequest(user, "GET", `/community/channels/${channelSlug}/messages?limit=80&view=list&cursor=${encodeURIComponent(warmupResult.olderCursor!)}`));
    } else {
      await timed(metrics, "presence", () => apiRequest(user, "GET", `/community/channels/${channelSlug}/presence`));
    }

    if (warmupResult.threadMessageId && iteration % 7 === 0) {
      await timed(metrics, "thread", () => apiRequest(user, "GET", `/community/channels/${channelSlug}/messages/${warmupResult.threadMessageId}/thread?limit=40&view=list`));
    }
    if (allowMutationPressure() && sendEvery > 0 && iteration % sendEvery === 0) {
      await timed(metrics, "send_message", () => apiRequest(user, "POST", `/community/channels/${channelSlug}/messages`, {
        body: `Scheduled send pressure ${workerIndex}-${iteration}-${Date.now()}`,
        client_message_id: `load-extra:${workerIndex}:${iteration}:${Date.now()}`
      }));
    }
    if (allowMutationPressure() && reactionEvery > 0 && iteration % reactionEvery === 0 && warmupResult.messageIds.length) {
      const messageId = warmupResult.messageIds[(iteration + workerIndex * 3) % warmupResult.messageIds.length]!;
      await timed(metrics, "reaction", () => apiRequest(user, "POST", `/community/channels/${channelSlug}/messages/${messageId}/reactions`, { reaction: "fire" }));
    }
    if (allowMutationPressure() && typingEvery > 0 && iteration % typingEvery === 0) {
      await timed(metrics, "typing", () => apiRequest(user, "POST", `/community/channels/${channelSlug}/typing`, { is_typing: true }));
    }
    iteration += 1;
  }
}

async function main() {
  if (userCount < 2) throw new Error("CHAT_LOAD_USERS must be at least 2.");
  if (durationMs < 5_000) throw new Error("CHAT_LOAD_DURATION_MS must be at least 5000.");
  const users = createUsers();
  const metrics: Metric[] = [];
  console.log(`Chat load harness: ${apiBaseUrl}, channel=${channelSlug}, users=${userCount}, concurrency=${concurrency}, sse=${sseClients}, duration=${durationMs}ms`);

  const fixtureMessages = await fixtureMessageCount();
  if (fixtureMessages < expectedMessageScale) {
    console.log(`Fixture warning: ${channelSlug} has ${fixtureMessages} messages, below expected scale ${expectedMessageScale}. Seed with CHAT_HEAVY_MESSAGE_COUNT=${expectedMessageScale} npm run db:seed:chat-heavy.`);
  }
  const warmupResult = await warmup(users, metrics);
  if (!warmupResult.messageIds.length) throw new Error(`No messages returned for ${channelSlug}. Run npm run db:seed:chat-heavy first.`);

  const sseAbort = new AbortController();
  const sseTasks = users.slice(0, sseClients).map((user) => openSse(user, metrics, sseAbort.signal));
  await exerciseSseReconnect(users[0]!, metrics);
  const stopAt = Date.now() + durationMs;
  await Promise.all(Array.from({ length: concurrency }, (_, index) => worker(index, users, metrics, stopAt, warmupResult)));
  sseAbort.abort();
  await Promise.allSettled(sseTasks);

  const labels = [...new Set(metrics.map((metric) => metric.label))].sort();
  const summaries = labels.map((label) => summarize(label, metrics));
  const errors = metrics.filter((metric) => !metric.ok).slice(0, 25);
  for (const summary of summaries) {
    console.log(`${summary.label.padEnd(18)} count=${String(summary.count).padStart(5)} ok=${String(summary.ok).padStart(5)} fail=${String(summary.failed).padStart(3)} p50=${String(summary.p50_ms).padStart(7)} p95=${String(summary.p95_ms).padStart(7)} p99=${String(summary.p99_ms).padStart(7)} max=${String(summary.max_ms).padStart(7)}`);
  }
  if (errors.length) console.log("Sample errors:", errors);

  await mkdir(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, `chat-load-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const report = {
    apiBaseUrl,
    channelSlug,
    fixtureMessages,
    expectedMessageScale,
    userCount,
    concurrency,
    sseClients,
    sseReconnectCycles,
    mutationPressure,
    durationMs,
    summaries,
    errors,
    db_pool: {
      total_count: dbPool.totalCount,
      idle_count: dbPool.idleCount,
      waiting_count: dbPool.waitingCount
    },
    ci: {
      passed: errors.length <= maxFailedRequests && fixtureMessages >= expectedMessageScale,
      max_failed_requests: maxFailedRequests
    },
    total_requests: metrics.length
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(path.join(reportDir, "chat-load-latest.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Saved chat load report: ${reportPath}`);

  const failed = metrics.filter((metric) => !metric.ok).length;
  if (failed > maxFailedRequests || fixtureMessages < expectedMessageScale) process.exitCode = 1;
  await dbPool.end();
}

main().catch(async (error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  await dbPool.end().catch(() => undefined);
  process.exitCode = 1;
});

