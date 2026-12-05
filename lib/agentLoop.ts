// One user turn of the agent loop, shared by the browser and the eval runner:
// ask /api/agent for the next step; if it wants tools, run them here against the
// session store (where every guardrail lives), send the results back; repeat until
// the model answers in text.

import { MAX_TOOL_ROUNDS, type ChatMessage, type ToolCall } from "./agentConfig";
import { runAgentTool } from "./agentTools";
import { isHinglish, replyIsHinglish, searchedDateThisTurn, withAssumedOrigin, withSpokenDate } from "./mustSay";
import type { Store } from "./session";

export interface AgentResponse {
  ok: boolean;
  provider?: string;
  model?: string;
  message?: { role: "assistant"; content: string | null; tool_calls?: ToolCall[] };
  error?: string;
}

/** POSTs the history to /api/agent. `base` is "" in the browser, "http://localhost:3100" in scripts. */
export function httpAgent(base = "") {
  return async (messages: ChatMessage[], today: string): Promise<AgentResponse> => {
    const res = await fetch(`${base}/api/agent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages, today }),
    });
    const json = await res.json().catch(() => ({ ok: false, message: `Agent returned ${res.status}` }));
    // Errors come back as { ok:false, error, message: "human text" }.
    if (!json.ok) return { ok: false, error: typeof json.message === "string" ? json.message : json.error ?? `HTTP ${res.status}` };
    return json;
  };
}

export interface TurnResult {
  ok: boolean;
  reply: string | null;
  error?: string;
  messages: ChatMessage[]; // full history after this turn
  provider?: string;
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export async function runTurn(opts: {
  history: ChatMessage[];
  userText: string;
  store: Store;
  ask: (messages: ChatMessage[], today: string) => Promise<AgentResponse>;
  onToolCall?: (name: string, args: Record<string, unknown>, result: unknown) => void;
}): Promise<TurnResult> {
  const messages: ChatMessage[] = [...opts.history, { role: "user", content: opts.userText }];
  opts.store.set((st) => ({ userTurn: (st.userTurn ?? 0) + 1, lastUserText: opts.userText }));
  let provider: string | undefined;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const res = await opts.ask(messages, opts.store.get().today);
    if (!res.ok || !res.message) return { ok: false, reply: null, error: res.error ?? "Agent error", messages: opts.history };
    provider = res.provider;
    const { content, tool_calls } = res.message;

    if (!tool_calls?.length) {
      let reply = (content ?? "").trim();
      // The user wrote Hinglish but the model answered in English: ask once more for the same reply in Hinglish.
      if (reply && isHinglish(opts.userText) && !replyIsHinglish(reply)) {
        const nudge: ChatMessage[] = [
          ...messages,
          { role: "assistant", content: reply },
          { role: "user", content: "Please say that again in Hinglish (Hindi words in English letters), same facts, no tools." },
        ];
        const redo = await opts.ask(nudge, opts.store.get().today).catch(() => null);
        const text = redo?.ok && !redo.message?.tool_calls?.length ? (redo.message?.content ?? "").trim() : "";
        if (text && replyIsHinglish(text)) reply = text;
      }
      const turnStart = opts.history.length;
      reply = withSpokenDate(reply, searchedDateThisTurn(messages.slice(turnStart)));
      reply = withAssumedOrigin(reply, messages);
      messages.push({ role: "assistant", content: reply });
      return { ok: true, reply, messages, provider };
    }
    if (round === MAX_TOOL_ROUNDS) break;

    messages.push({ role: "assistant", content: content ?? null, tool_calls });
    for (const call of tool_calls) {
      const args = parseArgs(call.function.arguments);
      const out = runAgentTool(opts.store, call.function.name, args);
      opts.onToolCall?.(call.function.name, args, JSON.parse(out));
      messages.push({ role: "tool", tool_call_id: call.id, content: out });
    }
  }
  const reply = "Sorry, that took too many steps. Could you say that again, more simply?";
  messages.push({ role: "assistant", content: reply });
  return { ok: true, reply, messages, provider };
}
