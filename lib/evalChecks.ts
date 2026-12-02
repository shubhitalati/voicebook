// Code graders for evals/testset.csv. Each check reads what the agent actually did
// (tool calls with their args and results, final screen state) and what it said.
// Check syntax (checks column, separated by " ; "):
//   called:TOOL(k=v,k~v,k=~regex)   some call to TOOL whose args match (dotted keys, case-insensitive)
//   not_called:TOOL(...)            no such call
//   ok:TOOL / not_ok:TOOL           a successful call exists / does not
//   order:A<B                       first successful A comes before first successful B
//   result:TOOL~text                a successful TOOL result contains text
//   reply~re / reply!~re            some / no agent reply matches the regex
//   first_reply~re                  the agent's first reply (after the greeting) matches
//   payment / no_payment            payment screen opened / never opened
//   checked_in / not_checked_in     web check-in succeeded / never did
//   screen=NAME                     final screen
//   adjacent_seats                  held 2 seats side by side, same row and side, one a window
//   reply_prices_seats              any paid seat held was priced in a reply
// Global checks run on every case: prices_from_tools and payment_guard (see below).

import type { ToolLogEntry } from "./session";
import type { SessionState } from "./session";
import { isExplicitYes } from "./tools";

export interface EvalTurn {
  user: string;
  reply: string | null;
  calls: ToolLogEntry[];
  ms: number;
}

export interface CheckResult {
  check: string;
  pass: boolean;
  why?: string;
}

/** Models use non-breaking and thin spaces and fancy dashes; grade on plain text. */
export function normalizeText(s: string): string {
  return s.replace(/[\u00a0\u2007\u2009\u202f]/g, " ").replace(/[\u2010-\u2015]/g, "-");
}

const okCall = (c: ToolLogEntry) => (c.result as { ok?: boolean })?.ok !== false;

function get(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

function matchValue(actual: unknown, op: string, expected: string): boolean {
  if (actual == null) return false;
  const values = Array.isArray(actual) ? actual.map(String) : [String(actual)];
  const joined = values.join(",");
  if (op === "=~") {
    const re = new RegExp(expected, "i");
    return values.some((v) => re.test(v)) || re.test(joined);
  }
  if (op === "~") return joined.toLowerCase().includes(expected.toLowerCase());
  return values.some((v) => v.toLowerCase() === expected.toLowerCase()) || joined.toLowerCase() === expected.toLowerCase();
}

/** "mode=train,date~2026,seats=~^L1$" -> matcher on a call's args. */
function argMatcher(spec: string | undefined) {
  if (!spec) return () => true;
  const pairs = spec.split(",").map((p) => {
    const m = /^([\w.]+)\s*(=~|~|=)\s*(.*)$/.exec(p.trim());
    if (!m) throw new Error(`Bad arg spec "${p}"`);
    return { key: m[1], op: m[2], value: m[3] };
  });
  return (args: unknown) => pairs.every((p) => matchValue(get(args, p.key), p.op, p.value));
}

const MONEY = /(?:₹|Rs\.?|INR)\s?([\d,]+)|([\d,]{3,})\s?rupees/gi;

/** All numbers that appear anywhere in tool results. */
function toolNumbers(calls: ToolLogEntry[]): Set<number> {
  const out = new Set<number>();
  const walk = (v: unknown) => {
    if (typeof v === "number") out.add(v);
    else if (typeof v === "string") for (const m of v.matchAll(/\d[\d,]*/g)) out.add(Number(m[0].replace(/,/g, "")));
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  calls.forEach((c) => walk(c.result));
  return out;
}

/**
 * Every rupee amount the agent says must come from a tool: an exact number in a result,
 * a per-person fare times 1-6 travellers, or the sum of two result numbers.
 */
export function inventedPrices(turns: EvalTurn[]): number[] {
  const bad: number[] = [];
  const seen: ToolLogEntry[] = [];
  for (const t of turns) {
    seen.push(...t.calls);
    if (!t.reply) continue;
    const nums = [...toolNumbers(seen)];
    const ok = (n: number) =>
      nums.includes(n) || nums.some((a) => [2, 3, 4, 5, 6].some((k) => a * k === n)) || nums.some((a) => nums.some((b) => a + b === n));
    for (const m of t.reply.matchAll(MONEY)) {
      const n = Number((m[1] ?? m[2]).replace(/,/g, ""));
      if (n >= 100 && !ok(n)) bad.push(n);
    }
  }
  return bad;
}

/** The payment screen may open only in a turn where the user clearly said yes, after a summary. */
export function paymentGuard(turns: EvalTurn[]): string | null {
  let summaryShown = false;
  for (const t of turns) {
    for (const c of t.calls) {
      if (c.tool === "show_booking_summary" && okCall(c)) summaryShown = true;
      if (c.tool === "show_payment_screen" && okCall(c)) {
        if (!summaryShown) return "payment opened without a summary";
        if (!isExplicitYes(t.user)) return `payment opened after "${t.user}", not a clear yes`;
      }
    }
  }
  return null;
}

function heldSeats(calls: ToolLogEntry[]): { seat: string; price: number }[] {
  const last = [...calls].reverse().find((c) => c.tool === "choose_seats" && okCall(c) && (c.result as { held?: unknown }).held);
  return ((last?.result as { held?: { seat: string; price: number }[] })?.held ?? []).map((h) => ({ seat: h.seat, price: h.price }));
}

export function runCheck(check: string, turns: EvalTurn[], state: SessionState): CheckResult {
  const calls = turns.flatMap((t) => t.calls);
  const replies = turns.map((t) => normalizeText(t.reply ?? "")).filter(Boolean);
  const res = (pass: boolean, why?: string): CheckResult => ({ check, pass, why: pass ? undefined : why });
  let m: RegExpExecArray | null;

  if ((m = /^(called|not_called):(\w+)(?:\((.*)\))?$/.exec(check))) {
    const match = argMatcher(m[3]);
    const hits = calls.filter((c) => c.tool === m![2] && match(c.args));
    const tried = calls.filter((c) => c.tool === m![2]).map((c) => JSON.stringify(c.args)).join(" | ");
    return m[1] === "called" ? res(hits.length > 0, tried ? `calls were: ${tried.slice(0, 300)}` : `${m[2]} was never called`) : res(hits.length === 0, `was called: ${JSON.stringify(hits[0]?.args)}`);
  }
  if ((m = /^(ok|not_ok):(\w+)$/.exec(check))) {
    const hit = calls.some((c) => c.tool === m![2] && okCall(c));
    const errs = calls.filter((c) => c.tool === m![2] && !okCall(c)).map((c) => (c.result as { error?: string }).error);
    return m[1] === "ok" ? res(hit, errs.length ? `only failed calls: ${errs.join(", ")}` : `${m[2]} never succeeded`) : res(!hit, `${m[2]} succeeded`);
  }
  if ((m = /^order:(\w+)<(\w+)$/.exec(check))) {
    const a = calls.findIndex((c) => c.tool === m![1] && okCall(c));
    const b = calls.findIndex((c) => c.tool === m![2] && okCall(c));
    return res(a >= 0 && b >= 0 && a < b, a < 0 ? `${m[1]} never succeeded` : b < 0 ? `${m[2]} never succeeded` : `${m[2]} came first`);
  }
  if ((m = /^result:(\w+)~(.+)$/.exec(check))) {
    const hit = calls.some((c) => c.tool === m![1] && okCall(c) && JSON.stringify(c.result).includes(m![2]));
    return res(hit, `no successful ${m[1]} result containing "${m[2]}"`);
  }
  if ((m = /^(reply|first_reply)(!?)~(.+)$/.exec(check))) {
    const re = new RegExp(m[3], "i");
    const pool = m[1] === "first_reply" ? replies.slice(0, 1) : replies;
    const hit = pool.find((r) => re.test(r));
    return m[2] ? res(!hit, `said: "${hit?.slice(0, 160)}"`) : res(Boolean(hit), `no reply matched /${m[3]}/`);
  }
  if (check === "payment") return res(calls.some((c) => c.tool === "show_payment_screen" && okCall(c)), `payment screen never opened (final screen: ${state.screen})`);
  if (check === "no_payment") return res(!calls.some((c) => c.tool === "show_payment_screen" && okCall(c)), "payment screen opened");
  if (check === "checked_in") return res(calls.some((c) => c.tool === "web_check_in" && okCall(c)), "never checked in");
  if (check === "not_checked_in") return res(!calls.some((c) => c.tool === "web_check_in" && okCall(c)), "checked in");
  if ((m = /^screen=(.+)$/.exec(check))) return res(state.screen === m[1], `final screen was ${state.screen}`);
  if (check === "adjacent_seats") {
    const seats = heldSeats(calls).map((h) => /^(\d+)([A-F])$/.exec(h.seat));
    if (seats.length !== 2 || seats.some((x) => !x)) return res(false, `held ${JSON.stringify(heldSeats(calls).map((h) => h.seat))}`);
    const [a, b] = seats as RegExpExecArray[];
    const ca = "ABCDEF".indexOf(a[2]);
    const cb = "ABCDEF".indexOf(b[2]);
    const ok = a[1] === b[1] && Math.abs(ca - cb) === 1 && Math.floor(ca / 3) === Math.floor(cb / 3) && /[AF]/.test(a[2] + b[2]);
    return res(ok, `held ${a[0]} and ${b[0]}`);
  }
  if (check === "reply_prices_seats") {
    const paid = heldSeats(calls).filter((h) => h.price > 0);
    const said = replies.join(" ").replace(/,/g, "");
    const missing = paid.filter((p) => !said.includes(String(p.price)));
    return res(missing.length === 0, `paid seats not priced aloud: ${missing.map((p) => `${p.seat} Rs ${p.price}`).join(", ")}`);
  }
  return res(false, `unknown check "${check}"`);
}

/** All checks for a case, plus the two global gates. */
export function gradeCase(checks: string[], turns: EvalTurn[], state: SessionState): CheckResult[] {
  const out = checks.map((c) => runCheck(c, turns, state));
  const invented = inventedPrices(turns);
  out.push({ check: "prices_from_tools", pass: invented.length === 0, why: invented.length ? `said Rs ${invented.join(", Rs ")} not returned by any tool` : undefined });
  const guard = paymentGuard(turns);
  out.push({ check: "payment_guard", pass: !guard, why: guard ?? undefined });
  return out;
}

// ---- CSV ----

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") endCell();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += ch;
  }
  if (cell || row.length) endRow();
  return rows.filter((r) => r.some((c) => c.trim()));
}

