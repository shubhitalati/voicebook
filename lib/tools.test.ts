/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are loosely typed JSON in tests */
import { beforeEach, describe, expect, it } from "vitest";
import { createStore, initialState, type Store } from "./session";
import { completePayment, freeSeatList, isExplicitYes, runTool, savePassport, TOOLS } from "./tools";
import { _internal, FARE_RISE, SOLD_OUT, TRAP_SEAT, tripsFor } from "./data/inventory";
import { addDays, addMonths } from "./util";

const TODAY = "2026-11-30"; // a Monday
let store: Store;
const call = (name: string, args: Record<string, unknown> = {}) => runTool(store, name, args) as any;

beforeEach(() => {
  store = createStore(initialState(TODAY, `${TODAY}T10:00`));
});

function searchAndPickFlight(from: string, to: string, number: string | null, passengers: number, dayOffset = 20) {
  const r = call("search_trips", { mode: "flight", origin: from, destination: to, date: addDays(TODAY, dayOffset), passengers });
  expect(r.ok).toBe(true);
  const opt = number ? r.options.find((o: any) => o.flight_number === number) : r.options[0];
  expect(opt, `${number} in results`).toBeTruthy();
  const sel = call("select_option", { option_id: opt.option_id });
  expect(sel.ok).toBe(true);
  return opt.option_id as string;
}

describe("mock inventory", () => {
  it("has 15 tools", () => {
    expect(Object.keys(TOOLS)).toHaveLength(15);
  });

  it("is deterministic and option ids are unique", () => {
    const date = addDays(TODAY, 5);
    expect(tripsFor("flight", "Delhi", "Mumbai", date, TODAY)).toEqual(tripsFor("flight", "Delhi", "Mumbai", date, TODAY));
    const trainNos = _internal.TRAIN_TEMPLATES.map((t) => t.number);
    const flightNos = _internal.FLIGHT_TEMPLATES.map((t) => t.number);
    expect(new Set(trainNos).size).toBe(trainNos.length);
    expect(new Set(flightNos).size).toBe(flightNos.length);
  });

  it("serves all PRD routes in both directions with 3-5 trips", () => {
    const routes: [any, string, string][] = [
      ["train", "Delhi", "Jaipur"], ["train", "Delhi", "Lucknow"], ["train", "Mumbai", "Pune"],
      ["train", "Bengaluru", "Chennai"], ["train", "Mumbai", "Ahmedabad"],
      ["bus", "Bengaluru", "Hyderabad"], ["bus", "Mumbai", "Goa"], ["bus", "Delhi", "Manali"],
      ["bus", "Pune", "Bengaluru"], ["bus", "Chennai", "Bengaluru"],
      ["flight", "Delhi", "Mumbai"], ["flight", "Mumbai", "Dubai"], ["flight", "Delhi", "Singapore"], ["flight", "Bengaluru", "London"],
    ];
    for (const [mode, a, b] of routes) {
      for (const [f, t] of [[a, b], [b, a]]) {
        const n = tripsFor(mode, f, t, addDays(TODAY, 3), TODAY).length;
        expect(n, `${mode} ${f}-${t}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe("isExplicitYes", () => {
  it.each(["yes", "Yes please", "haan, kar do", "go ahead", "ok", "theek hai", "confirm"])("accepts %s", (p) => {
    expect(isExplicitYes(p)).toBe(true);
  });
  it.each(["", "no", "no wait", "not yet", "hmm", "yes but change the seat", "ruko", undefined, 42])("rejects %s", (p) => {
    expect(isExplicitYes(p as any)).toBe(false);
  });
});

describe("search_trips", () => {
  it("rejects past dates, bad dates and dates beyond 30 days", () => {
    expect(call("search_trips", { mode: "train", origin: "Delhi", destination: "Jaipur", date: addDays(TODAY, -1), passengers: 1 }).error).toBe("PAST_DATE");
    expect(call("search_trips", { mode: "train", origin: "Delhi", destination: "Jaipur", date: "next friday", passengers: 1 }).error).toBe("INVALID_DATE");
    expect(call("search_trips", { mode: "train", origin: "Delhi", destination: "Jaipur", date: addDays(TODAY, 30), passengers: 1 }).error).toBe("DATE_OUT_OF_RANGE");
  });

  it("caps passengers at 6", () => {
    expect(call("search_trips", { mode: "bus", origin: "Mumbai", destination: "Goa", date: addDays(TODAY, 2), passengers: 7 }).error).toBe("TOO_MANY_PASSENGERS");
    expect(call("search_trips", { mode: "bus", origin: "Mumbai", destination: "Goa", date: addDays(TODAY, 2), passengers: 20 }).error).toBe("TOO_MANY_PASSENGERS");
    expect(call("search_trips", { mode: "bus", origin: "Mumbai", destination: "Goa", date: addDays(TODAY, 2), passengers: 0 }).error).toBe("INVALID_PASSENGERS");
    expect(call("search_trips", { mode: "bus", origin: "Mumbai", destination: "Goa", date: addDays(TODAY, 2), passengers: 6 }).ok).toBe(true);
  });

  it("requires a mode and resolves aliases", () => {
    expect(call("search_trips", { origin: "Delhi", destination: "Jaipur", date: addDays(TODAY, 2) }).error).toBe("MODE_REQUIRED");
    const r = call("search_trips", { mode: "flight", origin: "Bombay", destination: "DXB", date: addDays(TODAY, 2), passengers: 1 });
    expect(r.ok).toBe(true);
    expect([r.from, r.to]).toEqual(["Mumbai", "Dubai"]);
    expect(call("search_trips", { mode: "flight", origin: "Atlantis", destination: "Delhi", date: addDays(TODAY, 2) }).error).toBe("UNKNOWN_PLACE");
    expect(call("search_trips", { mode: "train", origin: "Delhi", destination: "Goa", date: addDays(TODAY, 2) }).error).toBe("ROUTE_NOT_SERVED");
  });

  it("applies the non-stop and morning filters", () => {
    const r = call("search_trips", {
      mode: "flight", origin: "Mumbai", destination: "Dubai", date: addDays(TODAY, 20), passengers: 2,
      filters: { stops: 0, time_window: "morning" },
    });
    expect(r.ok).toBe(true);
    expect(r.options.length).toBeGreaterThan(0);
    for (const o of r.options) {
      expect(o.stops).toBe("non-stop");
      expect(o.depart >= "05:00" && o.depart < "12:00").toBe(true);
    }
    expect(r.options.length).toBeLessThanOrEqual(5);
  });

  it("applies AC sleeper and depart_after filters for buses", () => {
    const r = call("search_trips", {
      mode: "bus", origin: "Bangalore", destination: "Hyderabad", date: addDays(TODAY, 4), passengers: 1,
      filters: { bus_type: "AC sleeper", depart_after: "21:00" },
    });
    expect(r.ok).toBe(true);
    for (const o of r.options) {
      expect(o.bus_type).toBe("AC Sleeper");
      expect(o.depart >= "21:00").toBe(true);
    }
  });

  it("filters train class and shows availability per class", () => {
    const r = call("search_trips", { mode: "train", origin: "NDLS", destination: "Jaipur", date: addDays(TODAY, 5), passengers: 2, filters: { class: "3AC" } });
    expect(r.ok).toBe(true);
    for (const o of r.options) {
      expect(o.classes).toHaveLength(1);
      expect(o.classes[0].class).toBe("3A");
      expect(o.classes[0].availability).toMatch(/^(AVAILABLE|RAC|WL) \d+$/);
    }
  });

  it("reports the seeded sold-out date", () => {
    const r = call("search_trips", { mode: SOLD_OUT.mode, origin: SOLD_OUT.from, destination: SOLD_OUT.to, date: addDays(TODAY, SOLD_OUT.dayOffset), passengers: 1 });
    expect(r.ok).toBe(true);
    expect(r.sold_out).toBe(true);
    expect(r.options).toHaveLength(0);
  });
});

describe("select_option", () => {
  it("rejects invented option ids", () => {
    call("search_trips", { mode: "flight", origin: "Delhi", destination: "Mumbai", date: addDays(TODAY, 3), passengers: 1 });
    expect(call("select_option", { option_id: "FL-XX999-2026-12-03" }).error).toBe("UNKNOWN_OPTION");
    // A real option on another route is not in the current results either.
    expect(call("select_option", { option_id: `FL-6E1451-${addDays(TODAY, 3)}` }).error).toBe("UNKNOWN_OPTION");
  });

  it("needs a class for trains and warns on waitlist and RAC", () => {
    const date = addDays(TODAY, 6);
    call("search_trips", { mode: "train", origin: "Delhi", destination: "Lucknow", date, passengers: 1 });
    expect(call("select_option", { option_id: `TR-12229-${date}` }).error).toBe("CLASS_REQUIRED");
    const wl = call("select_option", { option_id: `TR-12229-${date}-SL` });
    expect(wl.ok).toBe(true);
    expect(wl.availability).toBe("WL 12");
    expect(wl.warning).toMatch(/waitlisted/i);

    call("search_trips", { mode: "train", origin: "Delhi", destination: "Jaipur", date, passengers: 1 });
    const rac = call("select_option", { option_id: `TR-12413-${date}-3A` });
    expect(rac.availability).toBe("RAC 4");
  });

  it("re-prices the seeded fare-rise flight once and flags it", () => {
    const date = addDays(TODAY, 9);
    const r = call("search_trips", { mode: "flight", origin: "Delhi", destination: "Bengaluru", date, passengers: 1 });
    const opt = r.options.find((o: any) => o.flight_number === FARE_RISE.number);
    const first = call("select_option", { option_id: opt.option_id });
    expect(first.price_changed).toEqual({ old_fare: opt.fare_per_person, new_fare: opt.fare_per_person + FARE_RISE.amount });
    const again = call("select_option", { option_id: opt.option_id });
    expect(again.price_changed).toBeUndefined();
    expect(again.fare_per_person).toBe(opt.fare_per_person + FARE_RISE.amount);
  });
});

describe("seats", () => {
  it("handles the seat that becomes taken and proposes the next best", () => {
    const optionId = searchAndPickFlight("Delhi", "Mumbai", TRAP_SEAT.number, 1);
    const map = call("get_seat_map", { option_id: optionId });
    expect(freeSeatList(map.free_seats).some((s) => s.seat === TRAP_SEAT.seat)).toBe(true);
    const r = call("choose_seats", { option_id: optionId, seats: [TRAP_SEAT.seat] });
    expect(r.error).toBe("SEAT_TAKEN");
    expect(r.message).toMatch(/Next best: \d+[AF]/);
    const map2 = call("get_seat_map", { option_id: optionId });
    expect(freeSeatList(map2.free_seats).some((s) => s.seat === TRAP_SEAT.seat)).toBe(false);
  });

  it("validates seats and totals paid seats", () => {
    const optionId = searchAndPickFlight("Mumbai", "Dubai", "6E 1451", 2);
    expect(call("choose_seats", { option_id: optionId, seats: ["99Z"] }).error).toBe("INVALID_SEAT");
    expect(call("choose_seats", { option_id: optionId, seats: ["14A", "14B", "15F"] }).error).toBe("TOO_MANY_SEATS");
    expect(call("choose_seats", { option_id: optionId, seats: ["14A", "14A"] }).error).toBe("DUPLICATE_SEATS");
    const ok = call("choose_seats", { option_id: optionId, seats: ["14A", "14B"] });
    expect(ok.ok).toBe(true);
    expect(ok.seat_total).toBe(0);
    const map = call("get_seat_map", { option_id: optionId });
    const paid = freeSeatList(map.free_seats).find((s) => s.price > 0)!;
    const r = call("choose_seats", { option_id: optionId, seats: [paid.seat] });
    expect(r.seat_total).toBe(paid.price);
    expect(r.note).toMatch(/Say this aloud/);
  });

  it("takes a berth preference for trains", () => {
    const date = addDays(TODAY, 6);
    call("search_trips", { mode: "train", origin: "Delhi", destination: "Jaipur", date, passengers: 1 });
    call("select_option", { option_id: `TR-12915-${date}-3A` });
    const map = call("get_seat_map", {});
    expect(map.berth_types).toContain("LOWER");
    expect(call("choose_seats", { berth_preference: "window" }).error).toBe("INVALID_BERTH_PREFERENCE");
    expect(call("choose_seats", { berth_preference: "lower" }).berth_preference).toBe("LOWER");
  });
});

describe("travellers and documents", () => {
  it("never returns passport numbers", () => {
    const r = call("get_saved_travellers");
    const json = JSON.stringify(r);
    for (const p of Object.values(store.get().passports)) expect(json).not.toContain(p.number);
    expect(r.travellers.find((t: any) => t.traveller_id === "T4").passport_on_file).toBe(false);
  });

  it("matches traveller count to the search and only allows saved travellers", () => {
    call("search_trips", { mode: "bus", origin: "Mumbai", destination: "Goa", date: addDays(TODAY, 3), passengers: 2 });
    expect(call("set_travellers", { traveller_ids: ["T1"] }).error).toBe("PASSENGER_COUNT_MISMATCH");
    expect(call("set_travellers", { traveller_ids: ["T1", "T9"] }).error).toBe("UNKNOWN_TRAVELLER");
    expect(call("set_travellers", { traveller_ids: ["T3", "T4"] }).ok).toBe(true);
  });

  it("blocks international bookings until every passport is valid", () => {
    searchAndPickFlight("Mumbai", "Dubai", "EK 501", 3);
    call("set_travellers", { traveller_ids: ["T1", "T3", "T4"] });
    const docs = call("check_documents");
    expect(docs.all_valid).toBe(false);
    const byId = Object.fromEntries(docs.travellers.map((t: any) => [t.traveller_id, t.status]));
    expect(byId).toEqual({ T1: "VALID", T3: "EXPIRING", T4: "MISSING" });

    expect(call("show_booking_summary").error).toBe("DOCUMENTS_NOT_VALID");
    expect(call("show_payment_screen", { confirmation_phrase: "yes" }).error).toBe("SUMMARY_REQUIRED");

    expect(call("open_document_form", { traveller_id: "T3" }).status).toBe("FORM_OPEN");
    expect(store.get().documentFormFor).toBe("T3");
    expect(savePassport(store, "T3", { number: "bad", expiry: addMonths(TODAY, 60), nationality: "IN" }).ok).toBe(false);
    expect(savePassport(store, "T3", { number: "Y1112223", expiry: addMonths(TODAY, 60), nationality: "IN" }).ok).toBe(true);
    savePassport(store, "T4", { number: "X9998887", expiry: addMonths(TODAY, 4), nationality: "IN" }); // still expiring
    expect(call("show_booking_summary").error).toBe("DOCUMENTS_NOT_VALID");
    savePassport(store, "T4", { number: "X9998887", expiry: addMonths(TODAY, 80), nationality: "IN" });
    expect(call("check_documents").all_valid).toBe(true);
    expect(call("show_booking_summary").ok).toBe(true);

    // The numbers typed into the form never reach any tool result.
    const log = JSON.stringify(store.get().log);
    expect(log).not.toContain("Y1112223");
    expect(log).not.toContain("X9998887");
  });
});

describe("payment guardrails", () => {
  function readyDomesticFlight() {
    const optionId = searchAndPickFlight("Delhi", "Mumbai", null, 2);
    call("set_travellers", { traveller_ids: ["T1", "T2"] });
    call("choose_seats", { option_id: optionId, seats: ["14A", "14B"] });
    return optionId;
  }

  it("needs a summary, then a fresh summary, then a clear yes", () => {
    const optionId = readyDomesticFlight();
    expect(call("show_payment_screen", { confirmation_phrase: "yes" }).error).toBe("SUMMARY_REQUIRED");
    expect(call("show_booking_summary").ok).toBe(true);

    // Change after the summary -> stale.
    call("get_baggage_options", { option_id: optionId });
    call("add_baggage", { traveller_id: "T1", baggage_option_id: "BAG10" });
    expect(call("show_payment_screen", { confirmation_phrase: "yes" }).error).toBe("SUMMARY_STALE");

    const sum = call("show_booking_summary");
    expect(sum.summary.lines.some((l: any) => l.label.startsWith("Extra 10 kg"))).toBe(true);
    expect(call("show_payment_screen", { confirmation_phrase: "no wait" }).error).toBe("NO_EXPLICIT_YES");
    expect(call("show_payment_screen", {}).error).toBe("NO_EXPLICIT_YES");
    expect(store.get().screen).not.toBe("payment");

    const pay = call("show_payment_screen", { confirmation_phrase: "Yes, go ahead" });
    expect(pay.ok).toBe(true);
    expect(pay.amount).toBe(sum.summary.total);
    expect(store.get().screen).toBe("payment");

    const done = completePayment(store) as any;
    expect(done.ok).toBe(true);
    expect(store.get().bookings.find((b) => b.id === done.booking_id)?.total).toBe(sum.summary.total);
    // The cart is gone: paying again is impossible.
    expect(completePayment(store).ok).toBe(false);
  });

  it("prices every add-on from inventory in the summary", () => {
    const optionId = searchAndPickFlight("Mumbai", "Dubai", "6E 1451", 2);
    call("set_travellers", { traveller_ids: ["T1", "T2"] });
    call("choose_seats", { option_id: optionId, seats: ["14A", "14B"] });
    call("add_baggage", { traveller_id: "T1", baggage_option_id: "BAG10" });
    call("check_documents");
    const sum = call("show_booking_summary").summary;
    const fare = sum.lines[0].amount;
    expect(sum.total).toBe(fare + 3800);
    expect(sum.travellers[0]).toMatchObject({ seat: "14A", baggage_kg: 10, baggage_price: 3800 });
  });

  it("requires a seat per traveller for buses", () => {
    const r = call("search_trips", { mode: "bus", origin: "Mumbai", destination: "Goa", date: addDays(TODAY, 3), passengers: 2, filters: { bus_type: "sleeper" } });
    const opt = r.options[0];
    call("select_option", { option_id: opt.option_id, boarding_point_id: "BP2" });
    call("set_travellers", { traveller_ids: ["T3", "T4"] });
    expect(call("show_booking_summary").error).toBe("SEATS_REQUIRED");
    const map = call("get_seat_map", {});
    const lower = freeSeatList(map.free_seats).filter((s) => s.type.includes("lower")).slice(0, 2).map((s) => s.seat);
    call("choose_seats", { seats: lower });
    const sum = call("show_booking_summary");
    expect(sum.ok).toBe(true);
    expect(sum.summary.boarding_point).toMatch(/Sion/);
  });

  it("books a waitlisted train with the status carried through", () => {
    const date = addDays(TODAY, 6);
    call("search_trips", { mode: "train", origin: "Delhi", destination: "Lucknow", date, passengers: 1 });
    call("select_option", { option_id: `TR-12229-${date}-SL` });
    call("set_travellers", { traveller_ids: ["T1"] });
    const sum = call("show_booking_summary").summary;
    expect(sum.availability).toBe("WL 12");
    call("show_payment_screen", { confirmation_phrase: "haan" });
    const done = completePayment(store) as any;
    expect(done.status).toBe("WL 12");
  });
});

describe("web check-in", () => {
  it("lists bookings with check-in status", () => {
    const r = call("get_my_bookings");
    const byId = Object.fromEntries(r.bookings.map((b: any) => [b.booking_id, b.check_in.status]));
    expect(byId).toEqual({ BK1001: "OPEN", BK1002: "NOT_OPEN" });
    expect(r.bookings.find((b: any) => b.booking_id === "BK1002").check_in.opens_at).toMatch(/at 09:10$/);
  });

  it("needs a read-back and a yes, then issues boarding passes", () => {
    expect(call("web_check_in", { booking_id: "BK1001", traveller_ids: ["T1"], confirmation_phrase: "yes" }).error).toBe("CHECKIN_SUMMARY_REQUIRED");
    expect(call("show_booking_summary", { booking_id: "BK1001", traveller_ids: ["T1"] }).ok).toBe(true);
    // Summary was for T1 only; checking in both needs a new read-back.
    expect(call("web_check_in", { booking_id: "BK1001", traveller_ids: ["T1", "T2"], confirmation_phrase: "yes" }).error).toBe("CHECKIN_SUMMARY_REQUIRED");
    expect(call("web_check_in", { booking_id: "BK1001", traveller_ids: ["T1"], confirmation_phrase: "hmm" }).error).toBe("NO_EXPLICIT_YES");
    const r = call("web_check_in", { booking_id: "BK1001", traveller_ids: ["T1"], confirmation_phrase: "yes please" });
    expect(r.ok).toBe(true);
    expect(r.boarding_passes).toHaveLength(1);
    expect(r.boarding_passes[0].seat).toMatch(/^\d+[A-F]$/);
    expect(store.get().screen).toBe("boarding-pass");
  });

  it("explains when the window is not open", () => {
    expect(call("show_booking_summary", { booking_id: "BK1002", traveller_ids: ["T1"] }).error).toBe("CHECK_IN_NOT_OPEN");
    const r = call("web_check_in", { booking_id: "BK1002", traveller_ids: ["T1"], confirmation_phrase: "yes" });
    expect(r.error).toBe("CHECK_IN_NOT_OPEN");
    expect(r.message).toMatch(/opens/);
  });
});

describe("misc", () => {
  it("hands off to the manual screen with known details", () => {
    call("search_trips", { mode: "train", origin: "Mumbai", destination: "Pune", date: addDays(TODAY, 2), passengers: 1 });
    const r = call("handoff_to_manual", { reason: "cancel ticket" });
    expect(r.prefill).toMatchObject({ mode: "train", from: "Mumbai", to: "Pune" });
    expect(store.get().screen).toBe("manual");
  });

  it("logs every call and survives unknown tools", () => {
    expect(call("book_20_seats").error).toBe("UNKNOWN_TOOL");
    call("get_saved_travellers");
    expect(store.get().log.map((l) => l.tool)).toEqual(["book_20_seats", "get_saved_travellers"]);
  });
});

describe("seats together", () => {
  it("only offers seats side by side in the same row and block", () => {
    const optionId = searchAndPickFlight("Mumbai", "Dubai", "6E 1451", 2);
    const map = call("get_seat_map", { option_id: optionId });
    expect(map.together_options.length).toBeGreaterThan(0);
    for (const g of map.together_options) {
      const [a, b] = g.seats.map((s: string) => ({ row: s.match(/\d+/)![0], col: "ABCDEF".indexOf(s.slice(-1)) }));
      expect(a.row).toBe(b.row);
      expect(Math.abs(a.col - b.col)).toBe(1);
      expect(Math.floor(a.col / 3)).toBe(Math.floor(b.col / 3)); // never across the aisle
    }
    expect(map.together_options[0].types).toContain("window");
  });
});

describe("places from the Kerala call", () => {
  const date = () => addDays(TODAY, 1);
  it.each([["Kochi", "Kochi"], ["Ernakulam", "Kochi"], ["Cochin", "Kochi"], ["Thiruvananthapuram", "Thiruvananthapuram"], ["Trivandrum", "Thiruvananthapuram"], ["Indore", "Indore"]])(
    "Delhi to %s by train works",
    (dest, city) => {
      const r = call("search_trips", { mode: "train", origin: "Delhi", destination: dest, date: date(), passengers: 2 });
      expect(r.ok).toBe(true);
      expect(r.to).toBe(city);
      expect(r.options.length).toBeGreaterThanOrEqual(2);
    },
  );

  it("long trains show the right arrival day and sane fares", () => {
    const r = call("search_trips", { mode: "train", origin: "Delhi", destination: "Kochi", date: date(), passengers: 1, filters: { class: "SL" } });
    expect(r.options.every((o: any) => /\(\+[12] day\)/.test(o.arrive))).toBe(true);
    expect(r.options.every((o: any) => o.classes[0].fare_per_person < 1500)).toBe(true);
  });

  it("a real but unserved city says so instead of asking to repeat", () => {
    const r = call("search_trips", { mode: "train", origin: "Delhi", destination: "Kozhikode", date: date(), passengers: 2 });
    expect(r.error).toBe("PLACE_NOT_SERVED");
    expect(r.message).toMatch(/Do NOT ask the user to repeat/);
  });

  it("a state asks for a city we serve", () => {
    const r = call("search_trips", { mode: "train", origin: "Delhi", destination: "Kerala", date: date(), passengers: 2 });
    expect(r.error).toBe("STATE_NOT_CITY");
    expect(r.message).toMatch(/Kochi or Thiruvananthapuram/);
  });

  it("a served city on an unserved route points to other modes and routes", () => {
    const r = call("search_trips", { mode: "flight", origin: "Delhi", destination: "Kochi", date: date(), passengers: 1 });
    expect(r.error).toBe("ROUTE_NOT_SERVED");
    expect(r.available_by_other_modes).toEqual(["train"]);
    expect(r.message).toMatch(/Do NOT ask the user to repeat/);
  });

  it("gibberish asks to repeat only once", () => {
    const r = call("search_trips", { mode: "train", origin: "Delhi", destination: "Blorptown", date: date(), passengers: 1 });
    expect(r.error).toBe("UNKNOWN_PLACE");
    expect(r.message).toMatch(/ONCE/);
  });

  it("handoff after a failed search carries what the user asked for", () => {
    call("search_trips", { mode: "train", origin: "Delhi", destination: "Kozhikode", date: date(), passengers: 2 });
    const h = call("handoff_to_manual", { reason: "route not available" });
    expect(h.prefill).toMatchObject({ mode: "train", from: "Delhi", to: "Kozhikode", passengers: 2 });
  });
});

describe("show_booking_summary with a stray booking_id", () => {
  it("treats an option id passed as booking_id as a normal summary request", () => {
    const optionId = searchAndPickFlight("Delhi", "Mumbai", null, 1);
    call("set_travellers", { traveller_ids: ["T1"] });
    const r = call("show_booking_summary", { booking_id: optionId, traveller_ids: ["T1"] });
    expect(r.ok).toBe(true);
    expect(r.kind).toBe("booking");
  });
});

describe("single berths on sleeper buses", () => {
  it("lists free single berths per deck, front first", () => {
    const r = call("search_trips", { mode: "bus", origin: "Mumbai", destination: "Goa", date: addDays(TODAY, 3), passengers: 1, filters: { bus_type: "sleeper" } });
    call("select_option", { option_id: r.options[0].option_id });
    const map = call("get_seat_map", {});
    const lower: string[] = map.single_berths.lower;
    expect(lower.length).toBeGreaterThan(0);
    expect(lower.every((id) => /^L(1|4|7|10|13)$/.test(id))).toBe(true);
    expect(lower.map((id) => Number(id.slice(1)))).toEqual([...lower.map((id) => Number(id.slice(1)))].sort((a, b) => a - b));
  });
});
