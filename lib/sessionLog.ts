// One log file per conversation, written to /logs/<session_id>.json. The app (voice and
// text) and the smoke/eval scripts all write this same shape, so the milestone 6 eval
// runner can score any of them. No audio, and no passport numbers (tools never return them).

import type { SessionState, ToolLogEntry } from "./session";

export type Channel = "voice" | "text";

export interface LogLine {
  role: "user" | "agent" | "event";
  text: string;
  at: string;
}

export interface SessionLog {
  version: 1;
  session_id: string;
  conversation_id: string | null; // ElevenLabs conversation id, when known
  agent_id: string;
  channel: Channel;
  source: "app" | "script";
  today: string;
  started_at: string;
  ended_at: string | null;
  transcript: LogLine[];
  tool_calls: ToolLogEntry[];
  outcome: {
    final_screen: string;
    payment_screen_opened: boolean;
    payment_amount: number | null;
    booking_ids: string[];
    checked_in: boolean;
    handoff: boolean;
  };
}

/** Only ids that are safe as a filename: letters, digits, _ and -. */
export const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;
export const isSafeSessionId = (id: unknown): id is string => typeof id === "string" && SAFE_ID.test(id);

export function newLocalSessionId(channel: Channel, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
  return `${channel}_${stamp}_${Math.random().toString(36).slice(2, 8)}`;
}

/** What the session achieved, read from tool calls (not from what the agent said). */
export function outcomeOf(state: SessionState, calls: ToolLogEntry[]): SessionLog["outcome"] {
  const ok = (e: ToolLogEntry) => (e.result as { ok?: boolean })?.ok !== false;
  const pay = calls.filter((c) => c.tool === "show_payment_screen" && ok(c)).at(-1);
  return {
    final_screen: state.screen,
    payment_screen_opened: Boolean(pay),
    payment_amount: pay ? Number((pay.result as { amount?: number }).amount ?? 0) : null,
    booking_ids: calls
      .filter((c) => c.tool === "payment_completed")
      .map((c) => String((c.result as { booking_id?: string }).booking_id)),
    checked_in: calls.some((c) => c.tool === "web_check_in" && ok(c)),
    handoff: calls.some((c) => c.tool === "handoff_to_manual" && ok(c)),
  };
}

export function buildSessionLog(p: {
  sessionId: string;
  conversationId: string | null;
  agentId: string;
  channel: Channel;
  source: SessionLog["source"];
  startedAt: string;
  endedAt: string | null;
  transcript: LogLine[];
  state: SessionState;
  logStart: number;
}): SessionLog {
  const all = p.state.log;
  const calls = all.slice(p.logStart <= all.length ? p.logStart : 0);
  return {
    version: 1,
    session_id: p.sessionId,
    conversation_id: p.conversationId,
    agent_id: p.agentId,
    channel: p.channel,
    source: p.source,
    today: p.state.today,
    started_at: p.startedAt,
    ended_at: p.endedAt,
    transcript: p.transcript,
    tool_calls: calls,
    outcome: outcomeOf(p.state, calls),
  };
}
