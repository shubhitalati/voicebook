// Small, deterministic fixes applied to the agent's final reply each turn. The prompt asks for
// these, but a free-tier model sometimes skips them, so code makes sure the user hears them:
//  - the full spoken date of a search ("Sunday, 6 December"), not just "tomorrow";
//  - "From Delhi, I assume" when the user named only a destination;
//  - a Hinglish reply when the user wrote Hinglish (detected here, redone in runTurn).

import type { ChatMessage } from "./agentConfig";
import { USER } from "./data/people";
import { citiesIn } from "./data/places";
import { spokenDate } from "./util";

const HINGLISH = /\b(hai|hain|aap|aapke|kaunsi|kaun|chahiye|ji|ke liye|mil|wali|wala|batayein|bataiye|kal|raat|subah|shaam|log|se|ka|ki|ko|mujhe|kar|doon|karna|nahi|haan)\b/gi;
const HINGLISH_REPLY = /\b(hai|hain|aap|aapke|kaunsi|kaun|chahiye|ji|ke liye|mil|wali|batayein|bataiye)\b/i;

/** Two or more distinct Hindi words in English letters. */
export function isHinglish(text: string): boolean {
  const words = new Set((text.match(HINGLISH) ?? []).map((w) => w.toLowerCase()));
  return words.size >= 2;
}

export const replyIsHinglish = (reply: string) => HINGLISH_REPLY.test(reply);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Makes sure a reply after a search says the searched date in full. */
export function withSpokenDate(reply: string, searchedDate: string | undefined): string {
  if (!searchedDate || !reply) return reply;
  const spoken = spokenDate(searchedDate); // "Sunday, 6 December"
  const [day, rest] = spoken.split(", ");
  if (new RegExp(`${escape(day)},?\\s+${escape(rest)}`, "i").test(reply)) return reply;
  const rel = /\b(tomorrow|today|tonight|kal|aaj)\b/i;
  if (rel.test(reply)) return reply.replace(rel, (w) => `${w} (${spoken})`);
  return `For ${spoken}: ${reply}`;
}

/** Adds "From Delhi, I assume" when the user has named one city (not home) and nobody has mentioned a start. */
export function withAssumedOrigin(reply: string, messages: ChatMessage[]): string {
  if (!reply || new RegExp(`\\b${USER.homeCity}\\b`, "i").test(reply)) return reply;
  if (/\bfrom where|where (are you|will you be) (starting|travell?ing from|leaving from)|starting point\b/i.test(reply)) return reply;
  const userText = messages.filter((m) => m.role === "user").map((m) => m.content ?? "").join(" ");
  const said = messages.filter((m) => m.role === "assistant").map((m) => m.content ?? "").join(" ");
  if (new RegExp(`\\b${USER.homeCity}\\b`, "i").test(said)) return reply;
  if (/\bfrom\b|\bse\b/i.test(userText)) return reply;
  const cities = citiesIn(userText);
  if (cities.length !== 1 || cities[0] === USER.homeCity) return reply;
  return `${reply} From ${USER.homeCity}, I assume; tell me if not.`;
}

/** The date of the last successful search_trips in this turn's new messages, if any. */
export function searchedDateThisTurn(newMessages: ChatMessage[]): string | undefined {
  let date: string | undefined;
  for (const m of newMessages) {
    if (m.role !== "assistant" || !m.tool_calls) continue;
    for (const c of m.tool_calls) {
      if (c.function.name !== "search_trips") continue;
      const result = newMessages.find((x) => x.role === "tool" && x.tool_call_id === c.id);
      try {
        if (result && JSON.parse(result.content ?? "{}").ok === false) continue;
        const d = JSON.parse(c.function.arguments || "{}").date;
        if (typeof d === "string") date = d;
      } catch {
        /* malformed args: skip */
      }
    }
  }
  return date;
}
