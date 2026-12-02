/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are loosely typed JSON in tests */
import { beforeEach, describe, expect, it } from "vitest";
import { createStore, initialState, type Store } from "./session";
import { dynamicVariables, runAgentTool } from "./agentTools";
import { addDays } from "./util";

const TODAY = "2026-11-30";
let store: Store;
const agent = (name: string, p: Record<string, unknown> = {}) => JSON.parse(runAgentTool(store, name, p));

beforeEach(() => {
  store = createStore(initialState(TODAY, `${TODAY}T10:00`));
});

describe("agent adapter", () => {
  it("maps flat search params to filters", () => {
    const r = agent("search_trips", { mode: "flight", origin: "Mumbai", destination: "Dubai", date: addDays(TODAY, 20), passengers: 2, stops: "nonstop", time_window: "morning", travel_class: "economy" });
    expect(r.ok).toBe(true);
    expect(r.options.every((o: any) => o.stops === "non-stop" && o.depart < "12:00")).toBe(true);
    expect(store.get().search!.params.filters).toEqual({ stops: 0, time_window: "morning" });
  });

  it("treats 'any' as no filter and applies train class", () => {
    agent("search_trips", { mode: "train", origin: "Delhi", destination: "Jaipur", date: addDays(TODAY, 5), passengers: 1, stops: "any", time_window: "any", travel_class: "3A" });
    expect(store.get().search!.params.filters).toEqual({ class: "3A" });
  });

  it("logs agent calls with source agent", () => {
    agent("get_saved_travellers");
    expect(store.get().log.at(-1)).toMatchObject({ source: "agent", tool: "get_saved_travellers" });
  });

  it("makes web check-in a read-back then a second confirmed call", () => {
    const first = agent("web_check_in", { booking_id: "BK1001", traveller_ids: ["T1", "T2"], confirmation_phrase: "yes" });
    expect(first.error).toBe("READ_BACK_REQUIRED");
    expect(store.get().screen).toBe("checkin");
    expect(store.get().bookings[0].travellers.some((t) => t.checked_in)).toBe(false);

    expect(agent("web_check_in", { booking_id: "BK1001", traveller_ids: ["T1", "T2"], confirmation_phrase: "wait" }).error).toBe("NO_EXPLICIT_YES");
    const second = agent("web_check_in", { booking_id: "BK1001", traveller_ids: ["T1", "T2"], confirmation_phrase: "haan" });
    expect(second.ok).toBe(true);
    expect(second.boarding_passes).toHaveLength(2);
  });

  it("does not show a read-back when check-in is not open", () => {
    const r = agent("web_check_in", { booking_id: "BK1002", traveller_ids: ["T1"], confirmation_phrase: "yes" });
    expect(r.error).toBe("CHECK_IN_NOT_OPEN");
  });

  it("still blocks payment without a summary", () => {
    expect(agent("show_payment_screen", { confirmation_phrase: "yes" }).error).toBe("SUMMARY_REQUIRED");
  });

  it("sends today as a dynamic variable", () => {
    expect(dynamicVariables(store)).toEqual({ today: "Monday, 30 November 2026 (2026-11-30)" });
  });
});

describe("exact departure times from the agent", () => {
  it("'non-stop before 10 am' excludes later flights", () => {
    const s = createStore(initialState(TODAY, `${TODAY}T10:00`));
    const r = JSON.parse(runAgentTool(s, "search_trips", { mode: "flight", origin: "Delhi", destination: "Mumbai", date: addDays(TODAY, 10), passengers: 1, stops: "nonstop", depart_before: "10:00" }));
    expect(r.ok).toBe(true);
    expect(r.options.length).toBeGreaterThan(0);
    expect(r.options.every((o: any) => o.depart <= "10:00" && o.stops === "non-stop")).toBe(true);
  });
});
