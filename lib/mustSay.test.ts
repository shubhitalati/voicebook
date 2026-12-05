/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are loosely typed JSON in tests */
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "./agentConfig";
import { runTurn, type AgentResponse } from "./agentLoop";
import { runAgentTool } from "./agentTools";
import { isHinglish, replyIsHinglish, withAssumedOrigin, withSpokenDate } from "./mustSay";
import { createStore, initialState } from "./session";
import { addDays } from "./util";

const TODAY = "2026-11-30";
const user = (content: string): ChatMessage => ({ role: "user", content });

describe("withSpokenDate", () => {
  it("adds the full date after 'tomorrow'", () => {
    expect(withSpokenDate("I found 2 trains tomorrow evening.", "2026-12-01")).toBe("I found 2 trains tomorrow (Tuesday, 1 December) evening.");
  });
  it("prepends the date when no day word is said", () => {
    expect(withSpokenDate("Two trains have 2A.", "2026-12-01")).toBe("For Tuesday, 1 December: Two trains have 2A.");
  });
  it("leaves replies that already say it, and replies with no search", () => {
    expect(withSpokenDate("On Tuesday 1 December there are two.", "2026-12-01")).toBe("On Tuesday 1 December there are two.");
    expect(withSpokenDate("Who is travelling?", undefined)).toBe("Who is travelling?");
  });
});

describe("withAssumedOrigin", () => {
  it("says it assumes Delhi when only a destination was named", () => {
    expect(withAssumedOrigin("Train, bus or flight?", [user("Book me to Jaipur.")])).toBe("Train, bus or flight? From Delhi, I assume; tell me if not.");
  });
  it("does nothing when the start is known or already said", () => {
    expect(withAssumedOrigin("Which date?", [user("Mumbai to Goa bus")])).toBe("Which date?");
    expect(withAssumedOrigin("Which date?", [user("Mumbai se Goa")])).toBe("Which date?");
    expect(withAssumedOrigin("From Delhi? Train or bus?", [user("to Jaipur")])).toBe("From Delhi? Train or bus?");
    expect(withAssumedOrigin("Where are you starting from?", [user("to Jaipur")])).toBe("Where are you starting from?");
  });
});

describe("Hinglish", () => {
  it("detects Hinglish input and replies", () => {
    expect(isHinglish("Mumbai se Goa bus chahiye kal raat, do log.")).toBe(true);
    expect(isHinglish("Mumbai to Goa bus tomorrow night for two.")).toBe(false);
    expect(replyIsHinglish("Kal raat ke liye ek bus hai.")).toBe(true);
    expect(replyIsHinglish("There is one bus tonight.")).toBe(false);
  });

  it("runTurn asks once more for a Hinglish reply and keeps the nudge out of history", async () => {
    const store = createStore(initialState(TODAY, `${TODAY}T10:00`));
    const script: AgentResponse[] = [
      { ok: true, message: { role: "assistant", content: "Which bus would you like?" } },
      { ok: true, message: { role: "assistant", content: "Aapko kaunsi bus chahiye?" } },
    ];
    const res = await runTurn({ history: [], userText: "Mumbai se Goa bus chahiye kal raat", store, ask: async () => script.shift()! });
    expect(res.reply).toBe("Aapko kaunsi bus chahiye?");
    expect(res.messages.map((m) => m.content)).toEqual(["Mumbai se Goa bus chahiye kal raat", "Aapko kaunsi bus chahiye?"]);
  });

  it("keeps the English reply if the redo is not Hinglish or wants tools", async () => {
    const store = createStore(initialState(TODAY, `${TODAY}T10:00`));
    const script: AgentResponse[] = [
      { ok: true, message: { role: "assistant", content: "Which bus would you like?" } },
      { ok: true, message: { role: "assistant", content: null, tool_calls: [{ id: "x", type: "function", function: { name: "get_saved_travellers", arguments: "{}" } }] } },
    ];
    const res = await runTurn({ history: [], userText: "Mumbai se Goa bus chahiye kal raat", store, ask: async () => script.shift()! });
    expect(res.reply).toBe("Which bus would you like?");
  });
});

describe("bus boarding point guard", () => {
  const setup = () => {
    const store = createStore(initialState(TODAY, `${TODAY}T10:00`));
    const agent = (name: string, p: Record<string, unknown> = {}) => JSON.parse(runAgentTool(store, name, p));
    const r = agent("search_trips", { mode: "bus", origin: "Bengaluru", destination: "Hyderabad", date: addDays(TODAY, 4), passengers: 1 });
    expect(r.ok).toBe(true);
    expect(r.options[0].boarding_points).toBeTruthy();
    return { store, agent, opt: r.options[0] };
  };

  it("refuses the summary until a boarding point is chosen, then allows it without losing seats", () => {
    const { store, agent, opt } = setup();
    expect(agent("select_option", { option_id: opt.option_id }).ok).toBe(true);
    const map = agent("get_seat_map", {});
    const free = map.seats?.find((s: any) => s.available)?.id ?? map.free?.[0];
    if (free) expect(agent("choose_seats", { seat_ids: [free] }).ok).toBe(true);
    expect(agent("show_booking_summary", {}).error).toBe("BOARDING_POINT_REQUIRED");

    const trip = store.get().selection!.trip as any;
    store.set((st) => ({ userTurn: (st.userTurn ?? 0) + 1, lastUserText: "The first one." })); // the user answers in a later turn
    const seatsBefore = JSON.stringify(store.get().selection);
    const again = agent("select_option", { option_id: opt.option_id, boarding_point_id: trip.boardingPoints[0].id, dropping_point_id: trip.droppingPoints?.[0]?.id });
    expect(again.ok).toBe(true);
    expect(store.get().selection!.boardingChosen).toBe(true);
    expect(JSON.parse(seatsBefore).seats ?? null).toEqual((store.get().selection as any).seats ?? null);
    expect(agent("show_booking_summary", {}).error).not.toBe("BOARDING_POINT_REQUIRED");
  });
});

describe("bus boarding point by name", () => {
  it("select_option accepts 'Silk Board' as well as its id", () => {
    const store = createStore(initialState(TODAY, `${TODAY}T10:00`));
    const agent = (name: string, p: Record<string, unknown> = {}) => JSON.parse(runAgentTool(store, name, p));
    const r = agent("search_trips", { mode: "bus", origin: "Bengaluru", destination: "Hyderabad", date: addDays(TODAY, 4), passengers: 1 });
    const trip = r.options[0];
    const name = trip.boarding_points.split(", ")[1];
    store.set({ lastUserText: `${name}, please` });
    expect(agent("select_option", { option_id: trip.option_id, boarding_point_id: `${name}, please` }).ok).toBe(true);
    const sel = store.get().selection!;
    expect((sel.trip as any).boardingPoints.find((p: any) => p.id === sel.boardingPointId).name).toBe(name);
    expect(sel.boardingChosen).toBe(true);
  });
});

describe("model-picked boarding point", () => {
  it("does not count when the user never named it (same turn), and the summary is still refused", () => {
    const store = createStore(initialState(TODAY, `${TODAY}T10:00`));
    const agent = (name: string, p: Record<string, unknown> = {}) => JSON.parse(runAgentTool(store, name, p));
    store.set({ userTurn: 1, lastUserText: "Yes." });
    const r = agent("search_trips", { mode: "bus", origin: "Bengaluru", destination: "Hyderabad", date: addDays(TODAY, 4), passengers: 1 });
    const opt = r.options[0];
    const first = (store.get().search!.trips[0] as any).boardingPoints[0].id;
    agent("select_option", { option_id: opt.option_id, boarding_point_id: first });
    agent("select_option", { option_id: opt.option_id, boarding_point_id: first });
    expect(store.get().selection!.boardingChosen).toBe(false);
    expect(agent("show_booking_summary", {}).error).toBe("BOARDING_POINT_REQUIRED");
  });

  it("a tap on the Seats screen counts", async () => {
    const { runTool } = await import("./tools");
    const store = createStore(initialState(TODAY, `${TODAY}T10:00`));
    runAgentTool(store, "search_trips", { mode: "bus", origin: "Bengaluru", destination: "Hyderabad", date: addDays(TODAY, 4), passengers: 1 });
    const trip = store.get().search!.trips[0] as any;
    runAgentTool(store, "select_option", { option_id: trip.id });
    runTool(store, "select_option", { option_id: trip.id, boarding_point_id: trip.boardingPoints[1].id }, "ui");
    expect(store.get().selection!.boardingChosen).toBe(true);
  });
});
