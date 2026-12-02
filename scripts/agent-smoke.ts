// Text-only smoke test against the real ElevenLabs agent: the agent's client tools run
// on a local session store with the mock inventory, and every turn and tool call is printed.
//   npx tsx --env-file=.env.local scripts/agent-smoke.ts "first message" "second message" ...
// Uses no voice minutes' worth of audio; it is a text session.

import { mkdirSync, writeFileSync } from "node:fs";
import { Conversation } from "@elevenlabs/client";
import { buildSessionLog, newLocalSessionId, type LogLine } from "../lib/sessionLog";
import { AGENT_TOOL_NAMES, dynamicVariables, runAgentTool } from "../lib/agentTools";
import { createStore, initialState } from "../lib/session";
import { addDays, localToday } from "../lib/util";

const agentId = process.env.NEXT_PUBLIC_AGENT_ID;
if (!agentId) throw new Error("Set NEXT_PUBLIC_AGENT_ID in .env.local");

const today = localToday();
const store = createStore(initialState(today, `${today}T10:00`));
const fill = (s: string) => s.replace(/\{\+(\d+)\}/g, (_, n) => addDays(today, Number(n)));
const turns = (process.argv.slice(2).length ? process.argv.slice(2) : [
  "Book me a flight from Mumbai to Dubai on {+20}, non-stop, morning, for me and my husband.",
  "The IndiGo one at 7:05. Window seats together please.",
  "No extra baggage.",
  "Yes, go ahead.",
]).map(fill);

let lastActivity = Date.now();
const transcript: LogLine[] = [];
const startedAt = new Date().toISOString();
const touch = () => (lastActivity = Date.now());
const short = (s: string, n = 400) => (s.length > n ? s.slice(0, n) + "…" : s);

const clientTools = Object.fromEntries(
  AGENT_TOOL_NAMES.map((name) => [
    name,
    (params: Record<string, unknown>) => {
      touch();
      const out = runAgentTool(store, name, params ?? {});
      const r = JSON.parse(out);
      console.log(`   🔧 ${name}(${short(JSON.stringify(params), 200)}) -> ${r.ok ? "ok" : r.error}`);
      return out;
    },
  ]),
);

async function waitQuiet(ms = 5000, max = 45000) {
  const start = Date.now();
  await new Promise((r) => setTimeout(r, 800));
  while (Date.now() - lastActivity < ms && Date.now() - start < max) await new Promise((r) => setTimeout(r, 300));
}

async function main() {
  const conv = await Conversation.startSession({
    agentId: agentId!,
    textOnly: true,
    connectionType: "websocket",
    dynamicVariables: dynamicVariables(store),
    clientTools,
    onMessage: ({ message, role }) => {
      touch();
      transcript.push({ role, text: message, at: new Date().toISOString() });
      console.log(`${role === "agent" ? "🤖 Agent" : "🧑 User "}: ${message}`);
    },
    onError: (m) => console.log("❌ error:", m),
    onDisconnect: (d) => console.log("— disconnected:", JSON.stringify(d).slice(0, 300)),
  });
  touch();
  await waitQuiet(3000);
  for (const t of turns) {
    console.log(`🧑 User : ${t}`);
    transcript.push({ role: "user", text: t, at: new Date().toISOString() });
    touch();
    conv.sendUserMessage(t);
    await waitQuiet();
  }
  const conversationId = conv.getId() || null;
  await conv.endSession();
  const log = buildSessionLog({
    sessionId: conversationId ?? newLocalSessionId("text"),
    conversationId,
    agentId: agentId!,
    channel: "text",
    source: "script",
    startedAt,
    endedAt: new Date().toISOString(),
    transcript,
    state: store.get(),
    logStart: 0,
  });
  mkdirSync("logs", { recursive: true });
  writeFileSync(`logs/${log.session_id}.json`, JSON.stringify(log, null, 2));
  console.log(`\nSaved logs/${log.session_id}.json`, JSON.stringify(log.outcome));
  const s = store.get();
  console.log("\nFinal screen:", s.screen, "| payment open:", Boolean(s.payment), s.payment ? `Rs ${s.payment.amount}` : "");
  console.log("Tool calls:", s.log.map((l) => l.tool).join(", "));
  process.exit(0);
}

main().catch((e) => {
  console.error("Failed:", e?.message ?? e);
  process.exit(1);
});
