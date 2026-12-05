// The agent's brain. The browser sends the chat history; this route adds the system
// prompt and the 15 tool definitions, asks Groq (Gemini as fallback on 429) for the next
// step, and returns either tool calls (which the browser runs against its own session
// state, where the guardrails live) or a text reply. API keys never leave the server.

import { NextResponse } from "next/server";
import { MODELS, TOOL_DEFS, TOOL_NAMES, compactHistory, firstReplyOnly, systemPrompt, trimOptionLists, type ChatMessage, type ToolCall } from "@/lib/agentConfig";
import { DATE_RE, addDays, localToday } from "@/lib/util";

export const runtime = "nodejs";

const MAX_BODY = 300_000;
const MAX_MESSAGES = 120;
const MAX_CONTENT = 12_000;
const RATE = { windowMs: 60_000, max: 40 }; // per client IP, protects your free quota

const hits = new Map<string, number[]>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE.windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > RATE.max;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const err = (status: number, error: string, message: string) => NextResponse.json({ ok: false, error, message }, { status });

/** Accepts only user / assistant / tool messages for our own tools. The system prompt is always the server's. */
function validMessages(v: unknown): v is ChatMessage[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_MESSAGES) return false;
  return v.every((m) => {
    if (!m || typeof m !== "object") return false;
    const content = (m as { content?: unknown }).content;
    if (content != null && (typeof content !== "string" || content.length > MAX_CONTENT)) return false;
    switch ((m as { role?: unknown }).role) {
      case "user":
        return typeof content === "string";
      case "tool":
        return typeof (m as { tool_call_id?: unknown }).tool_call_id === "string" && typeof content === "string";
      case "assistant": {
        const calls = (m as { tool_calls?: unknown }).tool_calls;
        if (calls == null) return true;
        return Array.isArray(calls) && calls.every((c) => TOOL_NAMES.includes(c?.function?.name) && typeof c?.function?.arguments === "string");
      }
      default:
        return false;
    }
  });
}

interface ProviderResult {
  status: number;
  retryAfterSec?: number;
  message?: { content: string | null; tool_calls?: ToolCall[] };
  error?: string;
}

async function callProvider(p: (typeof MODELS)[number], key: string, messages: unknown[]): Promise<ProviderResult> {
  const res = await fetch(`${p.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: p.model,
      messages,
      tools: TOOL_DEFS,
      tool_choice: "auto",
      temperature: 0.2,
      max_tokens: 1200,
      ...p.extra,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const retry = Number(res.headers.get("retry-after"));
    return { status: res.status, error: text.slice(0, 500), retryAfterSec: Number.isFinite(retry) ? retry : undefined };
  }
  const json = await res.json();
  if (process.env.NODE_ENV !== "production")
    console.log(`[agent] ${p.model} tokens: prompt ${json?.usage?.prompt_tokens} + completion ${json?.usage?.completion_tokens}; left this minute: ${res.headers.get("x-ratelimit-remaining-tokens")}`);
  const msg = json?.choices?.[0]?.message;
  if (!msg) return { status: 502, error: "No message in model response" };
  return { status: 200, message: { content: msg.content ?? null, tool_calls: msg.tool_calls } };
}

/** Gives every tool call an id and keeps only well-formed calls to our 15 tools. */
function normalizeCalls(calls: ToolCall[] | undefined): ToolCall[] | undefined {
  if (!calls?.length) return undefined;
  return calls
    .filter((c) => TOOL_NAMES.includes(c?.function?.name))
    .map((c, i) => ({
      id: c.id || `call_${Date.now()}_${i}`,
      type: "function" as const,
      function: { name: c.function.name, arguments: typeof c.function.arguments === "string" ? c.function.arguments : JSON.stringify(c.function.arguments ?? {}) },
    }));
}

export async function POST(req: Request) {
  const available = MODELS.filter((m) => process.env[m.keyEnv]);
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!available.length)
    return err(503, "NO_API_KEY", "Add GROQ_API_KEY to .env.local and restart the dev server.");

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) return err(429, "RATE_LIMITED", "Too many requests. Wait a minute and try again.");

  const raw = await req.text();
  if (raw.length > MAX_BODY) return err(413, "TOO_LARGE", "Conversation is too long. Start a new one.");
  let body: { messages?: unknown; today?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return err(400, "BAD_JSON", "Body must be JSON.");
  }
  if (!validMessages(body.messages)) return err(400, "BAD_MESSAGES", "Invalid chat history.");

  // The browser's local date decides "today" (it may be a day off from the server's timezone).
  const serverToday = localToday();
  const today =
    typeof body.today === "string" && DATE_RE.test(body.today) && [addDays(serverToday, -1), serverToday, addDays(serverToday, 1)].includes(body.today)
      ? body.today
      : serverToday;

  const messages = [{ role: "system", content: systemPrompt(today) }, ...compactHistory(body.messages)];

  let last: ProviderResult = { status: 503, error: "No provider available" };
  const tryModel = async (m: (typeof MODELS)[number]) => {
    const key = process.env[m.keyEnv]!;
    let r: ProviderResult;
    try {
      r = await callProvider(m, key, messages);
    } catch {
      // Network blip (common on a phone hotspot): wait a moment and try once more.
      await sleep(2000);
      r = await callProvider(m, key, messages);
    }
    // Models sometimes emit a malformed tool call (Groq returns 400 tool_use_failed). One retry usually fixes it.
    if (r.status === 400 && r.error?.includes("tool_use_failed")) r = await callProvider(m, key, messages);
    return r;
  };
  const ok = (m: (typeof MODELS)[number], r: ProviderResult) =>
    NextResponse.json({
      ok: true,
      provider: m.provider,
      model: m.model,
      message: { role: "assistant", content: r.message!.content == null ? null : trimOptionLists(firstReplyOnly(r.message!.content)), tool_calls: normalizeCalls(r.message!.tool_calls) },
    });

  // Try each model in order; move on only when one is rate-limited (429). If all are, per-minute
  // limits refill in seconds, so wait once for the soonest one and go through the list again.
  let shortestWait = Infinity;
  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) {
      if (last.status !== 429 || shortestWait > 30) break;
      await sleep((shortestWait + 0.5) * 1000);
    }
    shortestWait = Infinity;
    for (const m of available) {
      try {
        last = await tryModel(m);
      } catch (e) {
        last = { status: 502, error: e instanceof Error ? e.message : String(e) };
      }
      if (last.status === 200 && last.message) return ok(m, last);
      if (last.status !== 429) break;
      shortestWait = Math.min(shortestWait, last.retryAfterSec ?? 30);
    }
    if (last.status !== 429) break;
  }

  if (last.status === 429 && /per day|TPD|RPD/i.test(last.error ?? "")) {
    const mins = Math.max(1, Math.ceil((last.retryAfterSec ?? 600) / 60));
    return err(429, "DAILY_QUOTA", `Groq's free daily limit is used up. Try again in about ${mins} minutes${geminiKey ? "" : ", or add GEMINI_API_KEY as a fallback"}.`);
  }
  if (last.status === 429)
    return err(429, "QUOTA", geminiKey ? "Both Groq and Gemini are rate-limited. Wait a minute." : "Groq's free limit was hit. Wait a minute, or add GEMINI_API_KEY as a fallback.");
  if (last.status === 401) return err(502, "BAD_KEY", "The API key was rejected. Check GROQ_API_KEY in .env.local.");
  if (last.status === 404) return err(502, "MODEL_GONE", "The model in lib/agentConfig.ts is no longer available on Groq. Pick a current tool-calling model.");
  console.error("[agent] provider error", last.status, last.error);
  return err(502, "MODEL_ERROR", `The model call failed (${last.status}). Try again.`);
}
