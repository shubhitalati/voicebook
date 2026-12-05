// Bridge between the ElevenLabs agent's client-tool schemas (agent/elevenlabs-setup.md)
// and the tool functions in tools.ts. The agent sends flat, voice-friendly params;
// this maps them to the tool inputs, runs the tool on the shared store and returns
// a JSON string for the LLM. Guardrails stay in tools.ts — nothing here relaxes them.

import type { Store } from "./session";
import { runTool, TOOLS, type ToolResult } from "./tools";
import { spokenDate } from "./util";

type Params = Record<string, unknown>;

const blank = (v: unknown) => v == null || v === "" || (typeof v === "string" && v.toLowerCase() === "any");

/** Flat search params from the agent -> search_trips({ ..., filters }). */
function mapSearch(p: Params): Params {
  const filters: Record<string, unknown> = {};
  const mode = String(p.mode ?? "").toLowerCase();

  if (!blank(p.stops)) {
    const s = String(p.stops).toLowerCase().replace(/[\s_-]/g, "");
    if (s === "nonstop" || s === "0" || s === "direct") filters.stops = 0;
    else if (s === "1stop" || s === "1" || s === "onestop") filters.stops = 1;
  }
  if (!blank(p.time_window)) filters.time_window = String(p.time_window).toLowerCase();
  // Exact times ("before 10 am" -> depart_before "10:00"), if the agent schema sends them.
  for (const k of ["depart_before", "depart_after"] as const)
    if (typeof p[k] === "string" && /^\d{1,2}:\d{2}$/.test(p[k] as string)) filters[k] = (p[k] as string).padStart(5, "0");
  if (!blank(p.travel_class) && mode === "train") filters.class = p.travel_class; // flights: economy only
  if (!blank(p.bus_type)) filters.bus_type = p.bus_type;
  if (!blank(p.airline)) filters.airline = p.airline;
  if (!blank(p.operator)) filters.operator = p.operator;
  if (!blank(p.max_price)) filters.max_price = Number(p.max_price);
  // Also accept a nested filters object, in case the agent schema is changed to send one.
  if (p.filters && typeof p.filters === "object") Object.assign(filters, p.filters);

  return {
    mode: p.mode,
    origin: p.origin,
    destination: p.destination,
    date: p.date,
    passengers: p.passengers ?? 1,
    filters,
  };
}

/**
 * The agent's show_booking_summary has no booking_id, so the check-in read-back is
 * shown by web_check_in itself: the first call (no fresh read-back for these
 * travellers) shows it and asks the agent to read it back; only a second call after
 * the user's yes checks in.
 */
function webCheckIn(store: Store, p: Params): ToolResult {
  const s = store.get();
  const ids = Array.isArray(p.traveller_ids) ? p.traveller_ids.map(String) : [];
  const sum = s.checkInSummary;
  const fresh =
    sum &&
    sum.version === s.checkInVersion &&
    sum.data.booking_id === String(p.booking_id) &&
    sum.data.traveller_ids.length === ids.length &&
    ids.every((id) => sum.data.traveller_ids.includes(id));
  if (!fresh) {
    const shown = runTool(store, "show_booking_summary", { booking_id: p.booking_id, traveller_ids: ids }, "agent");
    if (!shown.ok) return shown;
    return {
      ok: false,
      error: "READ_BACK_REQUIRED",
      message:
        "The check-in summary is now on screen. Read it back (flight, route, date, time, travellers, seats), ask 'Shall I check you in?', and call web_check_in again with the user's exact words only after a clear yes.",
      summary: shown,
    } as unknown as ToolResult;
  }
  return runTool(store, "web_check_in", p, "agent");
}

/** Runs one agent tool call and returns the string the LLM sees. */
/** The agent may not read back a bus booking whose boarding point is still the default. */
function needsBoardingPoint(store: Store): boolean {
  const s = store.get();
  return Boolean(s.selection && s.selection.trip.mode === "bus" && !s.selection.boardingChosen);
}

export function runAgentTool(store: Store, name: string, params: Params = {}): string {
  let result: ToolResult;
  if (name === "search_trips") result = runTool(store, name, mapSearch(params), "agent");
  else if (name === "web_check_in") result = webCheckIn(store, params);
  else if (name === "show_booking_summary" && !params.booking_id && needsBoardingPoint(store)) {
    const trip = store.get().selection!.trip;
    const points = trip.mode === "bus" ? trip.boardingPoints : [];
    result = {
      ok: false,
      error: "BOARDING_POINT_REQUIRED",
      message: `Ask the user which boarding point they want first: ${points.map((p) => `${p.name} at ${p.time} (boarding_point_id ${p.id})`).join("; ")}. Use only these names, then call select_option with boarding_point_id.`,
    };
  }
  else result = runTool(store, name, params, "agent");
  return JSON.stringify(result);
}

export const AGENT_TOOL_NAMES = Object.keys(TOOLS);

/** Dynamic variables the agent prompt expects ({{today}}). */
export function dynamicVariables(store: Store): Record<string, string> {
  const s = store.get();
  // Only variables the prompt actually uses; the agent's prompt hard-codes name and city.
  return { today: `${spokenDate(s.today)} ${s.today.slice(0, 4)} (${s.today})` };
}
