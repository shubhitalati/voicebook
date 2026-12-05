// The 15 VoiceBook tools. The LLM only asks for these; the code here decides what
// is allowed. Every guardrail from the PRD's "code-level rules" lives in this file:
//   - no payment or check-in without a fresh summary and an explicit yes
//   - passenger cap of 6, no past dates
//   - international flights blocked until every passport is valid
//   - prices, seats and availability only ever come from inventory
//   - passport numbers are never returned
// Screens call the same functions (source "ui"), so taps obey the same rules.

import type {
  Availability,
  BerthPreference,
  BoardingPass,
  Booking,
  BusTrip,
  Mode,
  Passport,
  Seat,
  TrainClass,
  Trip,
} from "./types";
import { TRAIN_CLASSES } from "./types";
import {
  BAGGAGE_OPTIONS,
  BERTH_TYPES,
  BOOKING_WINDOW_DAYS,
  FARE_RISE,
  TRAP_SEAT,
  findOption,
  routeServed,
  seatMapFor,
  tripsFor,
} from "./data/inventory";
import {
  BUS_ROUTE_CITIES,
  FLIGHT_ROUTE_CITIES,
  STATE_CITIES,
  TRAIN_ROUTE_CITIES,
  destinationsFrom,
  knownUnservedPlace,
  resolveCity,
  routeLabel,
} from "./data/places";
import { TRAVELLERS } from "./data/people";
import type {
  BookingSummary,
  CheckInSummary,
  DocCheck,
  SearchFilters,
  SessionState,
  Store,
} from "./session";
import {
  addDays,
  addMonths,
  diffDays,
  formatDuration,
  hash,
  isValidDate,
  spokenDate,
  toMinutes,
} from "./util";

export const MAX_PASSENGERS = 6;
export const MAX_RESULTS = 5;

export type ToolResult = { ok: true; [k: string]: unknown } | { ok: false; error: string; message: string };

const fail = (error: string, message: string): ToolResult => ({ ok: false, error, message });

// ---------- helpers ----------

export function availabilityText(a: Availability): string {
  switch (a.kind) {
    case "AVAILABLE":
      return `AVAILABLE ${a.n}`;
    case "RAC":
      return `RAC ${a.n}`;
    case "WL":
      return `WL ${a.n}`;
    default:
      return "SOLD OUT";
  }
}

export function busTypeText(b: BusTrip): string {
  return `${b.ac ? "AC" : "Non-AC"} ${b.sleeper ? "Sleeper" : "Seater"}`;
}

const AFFIRMATIVE =
  /\b(yes|yeah|yep|yup|haan|haanji|han|ha|ji|sure|ok|okay|confirm|confirmed|proceed|go ahead|theek hai|thik hai|chalo|kar do|karo|book it|do it|pay|payment|correct)\b/;
const NEGATIVE = /\b(no|nope|nahi|nahin|na|don'?t|do not|not|wait|ruko|hold on|cancel|stop|change)\b/;

/** True only for a clear yes ("yes", "haan, kar do", "go ahead") with no negation. */
export function isExplicitYes(phrase: unknown): boolean {
  if (typeof phrase !== "string") return false;
  const p = phrase.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!p) return false;
  return AFFIRMATIVE.test(p) && !NEGATIVE.test(p);
}

const WINDOWS: Record<string, [number, number]> = {
  morning: [5 * 60, 12 * 60],
  afternoon: [12 * 60, 17 * 60],
  evening: [17 * 60, 21 * 60],
  night: [21 * 60, 29 * 60], // 21:00 to 05:00 next day
};

function inTimeWindow(depart: string, f: SearchFilters): boolean {
  let m = toMinutes(depart);
  if (f.time_window && WINDOWS[f.time_window]) {
    const [a, b] = WINDOWS[f.time_window];
    const mm = m < 5 * 60 && f.time_window === "night" ? m + 1440 : m;
    if (mm < a || mm >= b) return false;
  }
  if (f.depart_after && m < toMinutes(f.depart_after)) return false;
  if (f.depart_before) {
    m = toMinutes(depart);
    if (m > toMinutes(f.depart_before)) return false;
  }
  return true;
}

function parseBusType(s: string): { ac?: boolean; sleeper?: boolean } {
  const t = s.toLowerCase().replace(/[-\s]+/g, "_");
  const out: { ac?: boolean; sleeper?: boolean } = {};
  if (/non_?ac/.test(t)) out.ac = false;
  else if (/(^|_)ac($|_)/.test(t)) out.ac = true;
  if (t.includes("sleeper")) out.sleeper = true;
  else if (t.includes("seater")) out.sleeper = false;
  return out;
}

function normalizeClass(c: string): TrainClass | null {
  const t = c.toUpperCase().replace(/\s+/g, "");
  const map: Record<string, TrainClass> = {
    SL: "SL", SLEEPER: "SL", "3A": "3A", "3AC": "3A", THIRDAC: "3A", "2A": "2A", "2AC": "2A",
    SECONDAC: "2A", "1A": "1A", "1AC": "1A", FIRSTAC: "1A", CC: "CC", CHAIRCAR: "CC", ACCHAIRCAR: "CC",
  };
  return map[t] ?? null;
}

function effectiveFare(s: SessionState, trip: Trip, cls?: TrainClass): number {
  let fare: number;
  if (trip.mode === "train") fare = trip.classes.find((c) => c.class === cls)?.fare ?? 0;
  else fare = trip.fare;
  const optionId = trip.mode === "train" ? `${trip.id}-${cls}` : trip.id;
  if (trip.number === FARE_RISE.number && s.fareRiseApplied.includes(optionId)) fare += FARE_RISE.amount;
  return fare;
}

function placeText(p: { city: string; code: string }) {
  return `${p.city} (${p.code})`;
}

function compactTrip(trip: Trip, passengers: number) {
  const base = {
    depart: trip.depart,
    arrive: trip.arrive + (trip.arriveDayOffset ? ` (+${trip.arriveDayOffset} day)` : ""),
    duration: formatDuration(trip.durationMin),
  };
  if (trip.mode === "train") {
    return {
      train_id: trip.id,
      train: `${trip.number} ${trip.name}`,
      from_station: placeText(trip.from),
      to_station: placeText(trip.to),
      ...base,
      classes: trip.classes.map((c) => ({
        option_id: c.option_id,
        class: c.class,
        fare_per_person: c.fare,
        availability: availabilityText(c.availability),
      })),
    };
  }
  if (trip.mode === "bus") {
    return {
      option_id: trip.id,
      operator: trip.operator,
      bus_type: busTypeText(trip),
      ...base,
      rating: trip.rating,
      fare_per_person: trip.fare,
      seats_left: trip.seatsLeft,
      boarding_points: trip.boardingPoints.map((p) => p.name).join(", "),
    };
  }
  return {
    option_id: trip.id,
    airline: trip.operator,
    flight_number: trip.number,
    from: placeText(trip.from),
    to: placeText(trip.to),
    ...base,
    stops: trip.stops === 0 ? "non-stop" : `1 stop via ${trip.via}`,
    fare_per_person: trip.fare,
    fare_type: trip.fareType,
    seats_left: trip.seatsLeft,
    total_for_all: trip.fare * passengers,
  };
}

function clearCart(): Partial<SessionState> {
  return {
    selection: null,
    seats: [],
    berthPreference: null,
    baggage: {},
    documents: null,
    summary: null,
    payment: null,
  };
}

function bump(s: SessionState): Partial<SessionState> {
  // The old summary stays (so the agent gets SUMMARY_STALE, not SUMMARY_REQUIRED),
  // but its version no longer matches, and any open payment screen closes.
  return { cartVersion: s.cartVersion + 1, payment: null };
}

function travellerName(id: string): string {
  return TRAVELLERS.find((t) => t.id === id)?.name ?? id;
}

/** Passport status for one traveller against a travel date (valid needs 6 months beyond travel). */
export function passportStatus(p: Passport | undefined, travelDate: string, today: string): DocCheck["status"] {
  if (!p) return "MISSING";
  if (p.expiry <= today || p.expiry <= travelDate) return "EXPIRED";
  if (p.expiry < addMonths(travelDate, 6)) return "EXPIRING";
  return "VALID";
}

function docChecks(s: SessionState, ids: string[], travelDate: string): DocCheck[] {
  return ids.map((id) => {
    const p = s.passports[id];
    return { traveller_id: id, name: travellerName(id), status: passportStatus(p, travelDate, s.today), expiry: p?.expiry };
  });
}

function seatsFor(s: SessionState, trip: Trip): Seat[] {
  const map = seatMapFor(trip, s.today);
  if (!map) return [];
  const taken = new Set(s.takenSeats[trip.id] ?? []);
  return map.seats.map((seat) => (taken.has(seat.id) ? { ...seat, free: false } : seat));
}

function nextBestSeat(seats: Seat[], wanted: Seat, exclude: Set<string>): Seat | undefined {
  const primary = wanted.types[0];
  return seats
    .filter((x) => x.free && !exclude.has(x.id) && x.id !== wanted.id && x.types.includes(primary) && x.deck === wanted.deck)
    .sort((a, b) => a.price - b.price || Math.abs(a.row - wanted.row) - Math.abs(b.row - wanted.row))[0];
}

/** Minutes from now until departure, treating both as local wall-clock times. */
function minutesUntil(now: string, date: string, depart: string): number {
  const toMs = (iso: string) => {
    const [d, t] = iso.split("T");
    const [y, mo, da] = d.split("-").map(Number);
    const [h, mi] = t.split(":").map(Number);
    return Date.UTC(y, mo - 1, da, h, mi);
  };
  return Math.round((toMs(`${date}T${depart}`) - toMs(now)) / 60000);
}

export const CHECKIN_OPENS_MIN = 48 * 60;
export const CHECKIN_CLOSES_MIN = 60;

export function checkInStatus(s: SessionState, b: Booking) {
  if (b.mode !== "flight") return { status: "NOT_APPLICABLE" as const };
  if (b.travellers.every((t) => t.checked_in)) return { status: "CHECKED_IN" as const };
  const mins = minutesUntil(s.now, b.date, b.depart);
  if (mins <= CHECKIN_CLOSES_MIN) return { status: "CLOSED" as const };
  if (mins > CHECKIN_OPENS_MIN) {
    // Opens exactly 48 hours before departure: same clock time, two days earlier.
    return {
      status: "NOT_OPEN" as const,
      opens_at: `${spokenDate(addDays(b.date, -2))} at ${b.depart}`,
      opens_in_hours: Math.ceil((mins - CHECKIN_OPENS_MIN) / 60),
    };
  }
  return { status: "OPEN" as const, closes_at: `${CHECKIN_CLOSES_MIN} minutes before departure` };
}


function makePnr(seed: string): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let h = hash(seed);
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += chars[h % chars.length];
    h = Math.floor(h / chars.length) ^ hash(seed + i);
    h >>>= 0;
  }
  return out;
}

// ---------- the 15 tools ----------

type Args = Record<string, unknown>;
type ToolFn = (store: Store, args: Args) => ToolResult;

const NO_REPEAT =
  "The place was heard correctly; this prototype just has no inventory for it. Do NOT ask the user to repeat it or try other spellings or nearby stations.";

function servedRoutesText(mode: Mode): string {
  const routes = mode === "train" ? TRAIN_ROUTE_CITIES : mode === "bus" ? BUS_ROUTE_CITIES : FLIGHT_ROUTE_CITIES;
  return routeLabel(routes);
}

/** Explains a route we can't search, with what *is* available, so the agent can offer it. */
function notServed(mode: Mode, from: string, to: string): ToolResult {
  const otherModes = (["train", "bus", "flight"] as Mode[]).filter((m) => m !== mode && routeServed(m, from, to));
  const fromHere = destinationsFrom(mode, from);
  return {
    ok: false,
    error: "ROUTE_NOT_SERVED",
    message:
      `${NO_REPEAT} There are no ${mode}s from ${from} to ${to} in VoiceBook yet. ` +
      (otherModes.length ? `This route is available by ${otherModes.join(" and ")}: offer that. ` : "") +
      (fromHere.length ? `${mode[0].toUpperCase() + mode.slice(1)} routes from ${from}: ${fromHere.join(", ")}. ` : "") +
      "Tell the user plainly in one sentence, offer an available option, or offer handoff_to_manual.",
    available_by_other_modes: otherModes,
    destinations_from_origin: fromHere,
  } as unknown as ToolResult;
}

/** Diagnoses an origin/destination we couldn't resolve. */
function placeProblem(mode: Mode, originRaw: string, from: string | null, destRaw: string, to: string | null): ToolResult | null {
  for (const [raw, resolved] of [[originRaw, from], [destRaw, to]] as const) {
    if (resolved) continue;
    if (!raw) return fail("PLACE_REQUIRED", "Both origin and destination are needed. Ask for the missing one.");
    const state = STATE_CITIES[raw.toLowerCase()];
    if (state)
      return fail("STATE_NOT_CITY", `${raw} is a state. Ask which city: VoiceBook serves ${state.join(" or ")} there.`);
    const known = knownUnservedPlace(raw);
    if (known)
      return fail(
        "PLACE_NOT_SERVED",
        `${NO_REPEAT} VoiceBook has no ${mode}s to or from ${known} yet. Served ${mode} routes (either direction): ${servedRoutesText(mode)}. Say so in one sentence and offer one of these or handoff_to_manual.`,
      );
    return fail(
      "UNKNOWN_PLACE",
      `"${raw}" isn't a place VoiceBook knows. It may be misheard, or simply not covered. Ask the user to repeat it ONCE; if it still isn't recognised, say it isn't available yet and offer handoff_to_manual. Served ${mode} routes: ${servedRoutesText(mode)}.`,
    );
  }
  return null;
}

/** 1. search_trips */
const search_trips: ToolFn = (store, args) => {
  const s = store.get();
  const mode = String(args.mode ?? "").toLowerCase() as Mode;
  if (!["train", "bus", "flight"].includes(mode))
    return fail("MODE_REQUIRED", "Mode must be train, bus or flight. Ask the user which one.");

  store.set({
    lastSearchAttempt: { mode, from: args.origin, to: args.destination, date: args.date, passengers: args.passengers ?? 1 },
  });
  const passengers = Number(args.passengers ?? 1);
  if (!Number.isInteger(passengers) || passengers < 1)
    return fail("INVALID_PASSENGERS", "Passengers must be a whole number from 1 to 6.");
  if (passengers > MAX_PASSENGERS)
    return fail("TOO_MANY_PASSENGERS", `VoiceBook can book at most ${MAX_PASSENGERS} travellers at a time.`);

  const date = String(args.date ?? "");
  if (!isValidDate(date)) return fail("INVALID_DATE", "Date must be YYYY-MM-DD. Resolve relative dates first.");
  if (date < s.today) return fail("PAST_DATE", `${spokenDate(date)} is in the past. Ask for a future date.`);
  if (diffDays(date, s.today) >= BOOKING_WINDOW_DAYS)
    return fail("DATE_OUT_OF_RANGE", `Bookings are open for the next ${BOOKING_WINDOW_DAYS} days only.`);

  const originRaw = String(args.origin ?? "").trim();
  const destRaw = String(args.destination ?? "").trim();
  const from = resolveCity(originRaw);
  const to = resolveCity(destRaw);
  const placeError = placeProblem(mode, originRaw, from, destRaw, to);
  if (placeError) return placeError;
  if (from === to) return fail("SAME_PLACE", "Origin and destination are the same.");

  if (!routeServed(mode, from!, to!)) return notServed(mode, from!, to!);

  const filters = (args.filters && typeof args.filters === "object" ? args.filters : {}) as SearchFilters;
  const all = tripsFor(mode, from!, to!, date, s.today);
  let trips: Trip[] = all.filter((t) => inTimeWindow(t.depart, filters));

  if (mode === "train") {
    let cls: TrainClass | null = null;
    if (filters.class) {
      cls = normalizeClass(filters.class);
      if (!cls) return fail("INVALID_CLASS", `Train class must be one of ${TRAIN_CLASSES.join(", ")}.`);
    }
    trips = trips
      .map((t) => (t.mode === "train" && cls ? { ...t, classes: t.classes.filter((c) => c.class === cls) } : t))
      .filter((t) => t.mode === "train" && t.classes.length > 0);
    if (filters.train) {
      const q = filters.train.toLowerCase();
      trips = trips.filter((t) => t.mode === "train" && (t.number.includes(q) || t.name.toLowerCase().includes(q)));
    }
    if (filters.max_price != null)
      trips = trips.filter((t) => t.mode === "train" && t.classes.some((c) => c.fare <= Number(filters.max_price)));
  }

  if (mode === "bus") {
    if (filters.bus_type) {
      const bt = parseBusType(filters.bus_type);
      trips = trips.filter(
        (t) => t.mode === "bus" && (bt.ac == null || t.ac === bt.ac) && (bt.sleeper == null || t.sleeper === bt.sleeper),
      );
    }
    if (filters.operator) trips = trips.filter((t) => t.operator.toLowerCase().includes(filters.operator!.toLowerCase()));
    if (filters.min_rating != null) trips = trips.filter((t) => t.mode === "bus" && t.rating >= Number(filters.min_rating));
    if (filters.max_price != null) trips = trips.filter((t) => t.mode === "bus" && t.fare <= Number(filters.max_price));
  }

  if (mode === "flight") {
    if (filters.stops != null) trips = trips.filter((t) => t.mode === "flight" && t.stops <= Number(filters.stops));
    if (filters.airline) trips = trips.filter((t) => t.operator.toLowerCase().includes(filters.airline!.toLowerCase()) || t.number.toLowerCase().startsWith(filters.airline!.toLowerCase()));
    if (filters.max_price != null) trips = trips.filter((t) => t.mode === "flight" && t.fare <= Number(filters.max_price));
  }

  // Not enough seats for the party = not bookable.
  const bookable = trips.filter((t) => (t.mode === "train" ? true : t.seatsLeft >= passengers));
  const soldOut = trips.length > 0 && bookable.length === 0;

  const sort = filters.sort ?? (filters.max_price != null ? "price" : "departure");
  const priceOf = (t: Trip) => (t.mode === "train" ? Math.min(...t.classes.map((c) => c.fare)) : t.fare);
  bookable.sort((a, b) => {
    if (sort === "price") return priceOf(a) - priceOf(b);
    if (sort === "duration") return a.durationMin - b.durationMin;
    if (sort === "rating" && a.mode === "bus" && b.mode === "bus") return b.rating - a.rating;
    return a.depart.localeCompare(b.depart);
  });
  const shown = bookable.slice(0, MAX_RESULTS);

  const keepTravellers = s.travellerIds.length === passengers ? s.travellerIds : [];
  store.set((st) => ({
    ...clearCart(),
    ...bump(st),
    travellerIds: keepTravellers,
    search: {
      params: { mode, origin: String(args.origin), destination: String(args.destination), date, passengers, filters },
      from: from!,
      to: to!,
      trips: shown,
      totalMatches: bookable.length,
      soldOut,
    },
    screen: "results",
    manual: null,
  }));

  return {
    ok: true,
    mode,
    from,
    to,
    date,
    spoken_date: spokenDate(date),
    passengers,
    total_matches: bookable.length,
    sold_out: soldOut,
    note: soldOut
      ? "Everything on this date is sold out for this party size. Offer another date."
      : shown.length === 0
        ? "Nothing matches these filters. Offer to relax them."
        : mode === "train"
          ? "Each class has its own option_id and availability. Say availability before the user commits."
          : undefined,
    options: shown.map((t) => compactTrip(t, passengers)),
  };
};

/** 2. select_option */
/** A boarding point counts as chosen only if the user tapped it, said its name, or answered in a later turn. */
function userChoseBoarding(s: SessionState, args: Args, pointId: unknown, points: { id: string; name: string }[]): boolean {
  if (!pointId) return false;
  if (args.__ui) return true;
  const name = points.find((p) => p.id === pointId)?.name.toLowerCase();
  if (name && (s.lastUserText ?? "").toLowerCase().includes(name)) return true;
  return Boolean(s.selection && (s.userTurn ?? 0) > (s.selection.selectedTurn ?? 0));
}

const select_option: ToolFn = (store, args) => {
  const s = store.get();
  if (!s.search) return fail("NO_SEARCH", "Search first with search_trips.");
  const optionId = String(args.option_id ?? "");
  const found = findOption(optionId, s.today);
  const inResults = s.search.trips.some((t) =>
    t.mode === "train" ? optionId.startsWith(t.id) : t.id === optionId,
  );
  if (!found || !inResults) return fail("UNKNOWN_OPTION", "That option_id is not in the current results. Use an option_id from search_trips.");
  const { trip, trainClass } = found;

  // Accept a spoken point name ("Silk Board") as well as its id ("BP2").
  if (trip.mode === "bus") {
    const toId = (v: unknown, points: { id: string; name: string }[]) => {
      if (v == null || v === "") return v;
      const q = String(v).trim().toLowerCase();
      const hit = points.find((p) => p.id.toLowerCase() === q) ?? points.find((p) => p.name.toLowerCase() === q) ?? points.find((p) => q.includes(p.name.toLowerCase()) || p.name.toLowerCase().includes(q));
      return hit ? hit.id : v;
    };
    args = { ...args, boarding_point_id: toId(args.boarding_point_id, trip.boardingPoints), dropping_point_id: toId(args.dropping_point_id, trip.droppingPoints) };
  }

  // Same bus again, only to set the boarding/dropping point: update them and keep seats and travellers.
  if (trip.mode === "bus" && s.selection?.optionId === optionId && (args.boarding_point_id || args.dropping_point_id)) {
    const bp = args.boarding_point_id ? String(args.boarding_point_id) : s.selection.boardingPointId;
    const dp = args.dropping_point_id ? String(args.dropping_point_id) : s.selection.droppingPointId;
    if (!trip.boardingPoints.some((p) => p.id === bp))
      return fail("INVALID_BOARDING_POINT", `Boarding point must be one of ${trip.boardingPoints.map((p) => `${p.id} (${p.name})`).join(", ")}.`);
    if (!trip.droppingPoints.some((p) => p.id === dp))
      return fail("INVALID_DROPPING_POINT", `Dropping point must be one of ${trip.droppingPoints.map((p) => `${p.id} (${p.name})`).join(", ")}.`);
    const boardingChosen = userChoseBoarding(s, args, args.boarding_point_id, trip.boardingPoints) || Boolean(s.selection.boardingChosen);
    store.set((st) => ({ ...bump(st), selection: { ...st.selection!, boardingPointId: bp, droppingPointId: dp, boardingChosen } }));
    return { ok: true, option_id: optionId, boarding_point_id: bp, dropping_point_id: dp, note: "Boarding and dropping points updated; seats and travellers kept." };
  }

  if (trip.mode === "train" && !trainClass) {
    const t = s.search.trips.find((x) => x.id === trip.id);
    const classes = t && t.mode === "train" ? t.classes : trip.classes;
    return fail("CLASS_REQUIRED", `Pick a class first: ${classes.map((c) => `${c.class} (${availabilityText(c.availability)}, Rs ${c.fare}) option_id ${c.option_id}`).join("; ")}.`);
  }

  const pax = s.search.params.passengers;
  if (trip.mode !== "train" && trip.seatsLeft < pax)
    return fail("NOT_ENOUGH_SEATS", `Only ${trip.seatsLeft} seats left; the booking is for ${pax}.`);
  if (trainClass && trainClass.availability.kind === "SOLD_OUT")
    return fail("SOLD_OUT", "This class is sold out.");

  // Re-price: the fare-rise case in the seed changes price the first time it is selected.
  const listed = trip.mode === "train" ? trainClass!.fare : trip.fare;
  let priceChanged: { old_fare: number; new_fare: number } | undefined;
  let fareRiseApplied = s.fareRiseApplied;
  if (trip.number === FARE_RISE.number && !s.fareRiseApplied.includes(optionId)) {
    fareRiseApplied = [...s.fareRiseApplied, optionId];
    priceChanged = { old_fare: listed, new_fare: listed + FARE_RISE.amount };
  }
  const fare = effectiveFare({ ...s, fareRiseApplied }, trip, trainClass?.class);

  let boardingPointId: string | undefined;
  let droppingPointId: string | undefined;
  if (trip.mode === "bus") {
    boardingPointId = args.boarding_point_id ? String(args.boarding_point_id) : trip.boardingPoints[0].id;
    droppingPointId = args.dropping_point_id ? String(args.dropping_point_id) : trip.droppingPoints[0].id;
    if (!trip.boardingPoints.some((p) => p.id === boardingPointId))
      return fail("INVALID_BOARDING_POINT", `Boarding point must be one of ${trip.boardingPoints.map((p) => p.id).join(", ")}.`);
    if (!trip.droppingPoints.some((p) => p.id === droppingPointId))
      return fail("INVALID_DROPPING_POINT", `Dropping point must be one of ${trip.droppingPoints.map((p) => p.id).join(", ")}.`);
  }

  store.set((st) => ({
    ...clearCart(),
    ...bump(st),
    selection: { optionId, trip, trainClass, fare, boardingPointId, droppingPointId, boardingChosen: trip.mode === "bus" ? userChoseBoarding({ ...s, selection: null }, args, args.boarding_point_id, trip.boardingPoints) : undefined, selectedTurn: s.userTurn ?? 0 },
    fareRiseApplied,
    screen: "seats",
  }));

  const out: ToolResult = {
    ok: true,
    option_id: optionId,
    trip: compactTrip(trip, pax),
    fare_per_person: fare,
    fare_total: fare * pax,
    passengers: pax,
  };
  if (priceChanged) {
    out.price_changed = priceChanged;
    out.warning = `The fare went up from Rs ${priceChanged.old_fare} to Rs ${priceChanged.new_fare} per person. Tell the user and ask before continuing.`;
  }
  if (trainClass) {
    out.class = trainClass.class;
    out.availability = availabilityText(trainClass.availability);
    if (trainClass.availability.kind === "WL")
      out.warning = `This is waitlisted (WL ${trainClass.availability.n}). It may not confirm. Read this out and ask before booking.`;
    else if (trainClass.availability.kind === "RAC")
      out.warning = `This is RAC ${trainClass.availability.n}: a shared side-lower berth until it confirms. Read this out before booking.`;
  }
  if (trip.mode === "bus") {
    out.boarding_points = trip.boardingPoints;
    out.dropping_points = trip.droppingPoints;
    out.boarding_point_id = boardingPointId;
    out.dropping_point_id = droppingPointId;
    if (!store.get().selection?.boardingChosen)
      out.next = `Before the booking summary, ask which boarding point they want (${trip.boardingPoints.map((p) => `${p.name} ${p.time}`).join(", ")}); never pick one for them, use only these names, then call select_option again with boarding_point_id (the name is fine). If the user asks for seats or anything else first, do that first.`;
  }
  return out;
};

function requireSelection(s: SessionState, optionId: unknown) {
  if (!s.selection) return fail("NO_SELECTION", "Select an option first with select_option.");
  if (optionId != null && String(optionId) !== s.selection.optionId)
    return fail("OPTION_MISMATCH", `The selected option is ${s.selection.optionId}. Call select_option to switch.`);
  return null;
}

/** 3. get_seat_map */
const get_seat_map: ToolFn = (store, args) => {
  const s = store.get();
  const err = requireSelection(s, args.option_id);
  if (err) return err;
  const { trip, trainClass } = s.selection!;
  store.set({ screen: "seats" });

  if (trip.mode === "train") {
    return {
      ok: true,
      kind: "berth_preference",
      class: trainClass!.class,
      berth_types: [...BERTH_TYPES[trainClass!.class], "NO_PREFERENCE"],
      note: "Trains take a berth preference only; the railway allots the final berth. Use choose_seats with berth_preference.",
    };
  }
  const seats = seatsFor(s, trip);
  const free = seats.filter((x) => x.free && !s.seats.includes(x.id));
  return {
    ok: true,
    kind: trip.mode === "flight" ? "flight" : trip.sleeper ? "bus_sleeper" : "bus_seater",
    free_count: free.length,
    layout:
      trip.mode === "flight"
        ? "Rows 1-30, seats A-F. A/F window, C/D aisle, B/E middle. Rows 1-4 are front rows."
        : trip.sleeper
          ? "Lower deck L1-L15, upper deck U1-U15. Column 1 is single berths."
          : "Seats 1-40 in 2+2 rows. Seats ending at the edges are windows.",
    seat_codes: "free_seats lists seat ids by type; 14A is free, 2A:750 costs Rs 750.",
    // Sleeper buses: the model kept calling a double berth "single"; list singles explicitly, front first.
    ...(trip.mode === "bus" && trip.sleeper
      ? {
          single_berths: {
            lower: free.filter((x) => x.types.includes("single") && x.deck === "lower").sort((a, b) => a.row - b.row).map((x) => x.id),
            upper: free.filter((x) => x.types.includes("single") && x.deck === "upper").sort((a, b) => a.row - b.row).map((x) => x.id),
            note: "Single berths are for one person (column 1: L1, L4, L7, L10, L13 and U1, U4...). Others are double berths. Lower numbers are nearer the front.",
          },
        }
      : {}),
    together_options: seatsTogether(free, trip, s.search!.params.passengers),
    free_seats: groupFreeSeats(free),
    note:
      "Seats 'together' means side by side in the same row on the same side of the aisle: offer one of together_options, never seats across the aisle. Say the price of any paid seat before choosing it.",
  };
};

/**
 * Free seats grouped by type, as short codes: "14A" is free of charge, "2A:750" costs Rs 750.
 * Compact on purpose: the model's free tier is limited to a few thousand tokens a minute.
 */
export function groupFreeSeats(free: Seat[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const x of free) (out[x.types.join(" ")] ??= []).push(x.price ? `${x.id}:${x.price}` : x.id);
  return out;
}

/** Parses groupFreeSeats output back to seats (used by tests and the eval runner). */
export function freeSeatList(grouped: Record<string, string[]>): { seat: string; type: string; price: number }[] {
  return Object.entries(grouped).flatMap(([type, codes]) =>
    codes.map((c) => {
      const [seat, price] = c.split(":");
      return { seat, type, price: Number(price ?? 0) };
    }),
  );
}

/**
 * Groups of free seats that are actually next to each other, for the party size.
 * Window groups first, then cheapest, then nearest the front. Up to 5.
 */
export function seatsTogether(free: Seat[], trip: Trip, pax: number) {
  if (pax < 2) return [];
  // Column blocks with no aisle inside them.
  const blocks =
    trip.mode === "flight" ? [[0, 1, 2], [3, 4, 5]] : trip.mode === "bus" && trip.sleeper ? [[1, 2]] : [[0, 1], [2, 3]];
  const byPos = new Map(free.map((x) => [`${x.deck ?? ""}|${x.row}|${x.col}`, x]));
  const decks = [...new Set(free.map((x) => x.deck ?? ""))];
  const rows = [...new Set(free.map((x) => x.row))].sort((a, b) => a - b);
  const groups: { seats: string[]; types: string; price_total: number; hasWindow: boolean; row: number }[] = [];
  for (const deck of decks)
    for (const row of rows)
      for (const block of blocks)
        for (let i = 0; i + pax <= block.length; i++) {
          const run = block.slice(i, i + pax).map((c) => byPos.get(`${deck}|${row}|${c}`));
          if (run.some((x) => !x)) continue;
          const seats = run as Seat[];
          groups.push({
            seats: seats.map((x) => x.id),
            types: seats.map((x) => x.types.filter((t) => t !== "lower" && t !== "upper" && t !== "single")[0] ?? x.deck).join(" + "),
            price_total: seats.reduce((a, x) => a + x.price, 0),
            hasWindow: seats.some((x) => x.types.includes("window")),
            row,
          });
        }
  groups.sort((a, b) => Number(b.hasWindow) - Number(a.hasWindow) || a.price_total - b.price_total || a.row - b.row);
  return groups.slice(0, 5).map(({ seats, types, price_total }) => ({ seats, types, price_total }));
}

/** 4. choose_seats */
const choose_seats: ToolFn = (store, args) => {
  const s = store.get();
  const err = requireSelection(s, args.option_id);
  if (err) return err;
  const { trip, trainClass } = s.selection!;
  const pax = s.search!.params.passengers;

  if (trip.mode === "train") {
    const pref = String(args.berth_preference ?? "").toUpperCase().replace(/[\s-]+/g, "_") as BerthPreference;
    const allowed = [...BERTH_TYPES[trainClass!.class], "NO_PREFERENCE"];
    if (!allowed.includes(pref))
      return fail("INVALID_BERTH_PREFERENCE", `For ${trainClass!.class} use one of: ${allowed.join(", ")}.`);
    store.set((st) => ({ ...bump(st), berthPreference: pref, seats: [] }));
    return { ok: true, berth_preference: pref, note: "Preference saved. The railway allots the final berth." };
  }

  const requested = Array.isArray(args.seats) ? args.seats.map((x) => String(x).toUpperCase().trim()) : [];
  if (requested.length === 0) return fail("SEATS_REQUIRED", "Pass seats[] with one seat per traveller.");
  if (requested.length > pax) return fail("TOO_MANY_SEATS", `The booking is for ${pax}; pass at most ${pax} seats.`);
  if (new Set(requested).size !== requested.length) return fail("DUPLICATE_SEATS", "Each seat can be chosen once.");

  const seats = seatsFor(s, trip);
  const chosen: Seat[] = [];
  for (const id of requested) {
    const seat = seats.find((x) => x.id === id);
    if (!seat) return fail("INVALID_SEAT", `Seat ${id} does not exist on this ${trip.mode}.`);
    const isTrap = trip.number === TRAP_SEAT.number && id === TRAP_SEAT.seat;
    if (!seat.free || isTrap) {
      if (isTrap) {
        store.set((st) => ({
          takenSeats: { ...st.takenSeats, [trip.id]: [...(st.takenSeats[trip.id] ?? []), id] },
        }));
      }
      const alt = nextBestSeat(seats, seat, new Set(requested));
      return fail(
        "SEAT_TAKEN",
        `Seat ${id} was just taken.` +
          (alt ? ` Next best: ${alt.id} (${alt.types.join(" ")}, ${alt.price ? `Rs ${alt.price}` : "free"}). Propose it to the user.` : " Pick another seat."),
      );
    }
    chosen.push(seat);
  }

  store.set((st) => ({ ...bump(st), seats: requested, berthPreference: null }));
  const seatTotal = chosen.reduce((a, x) => a + x.price, 0);
  return {
    ok: true,
    held: chosen.map((x) => ({ seat: x.id, type: x.types.join(" "), price: x.price })),
    seat_total: seatTotal,
    note: seatTotal > 0 ? `Paid seats add Rs ${seatTotal}. Say this aloud.` : "All chosen seats are free.",
    next: "seat_total is only the seat surcharge, not the fare. Never state a trip total yourself; call show_booking_summary and read its total.",
  };
};

/** 5. get_baggage_options */
const get_baggage_options: ToolFn = (store, args) => {
  const s = store.get();
  const err = requireSelection(s, args.option_id);
  if (err) return err;
  const { trip } = s.selection!;
  if (trip.mode !== "flight") return fail("NOT_A_FLIGHT", "Extra baggage is only for flights.");
  store.set({ screen: "baggage" });
  return {
    ok: true,
    included: trip.international ? "30 kg check-in, 7 kg cabin" : "15 kg check-in, 7 kg cabin",
    options: BAGGAGE_OPTIONS(trip.international).map((b) => ({ baggage_option_id: b.id, extra_kg: b.kg, price_per_traveller: b.price })),
    note: "Priced per traveller. Use baggage_option_id NONE to remove.",
  };
};

/** 6. add_baggage */
const add_baggage: ToolFn = (store, args) => {
  const s = store.get();
  const err = requireSelection(s, null);
  if (err) return err;
  const { trip } = s.selection!;
  if (trip.mode !== "flight") return fail("NOT_A_FLIGHT", "Extra baggage is only for flights.");
  const tid = String(args.traveller_id ?? "");
  if (!TRAVELLERS.some((t) => t.id === tid)) return fail("UNKNOWN_TRAVELLER", "Use a traveller_id from get_saved_travellers.");
  if (s.travellerIds.length > 0 && !s.travellerIds.includes(tid))
    return fail("NOT_TRAVELLING", `${travellerName(tid)} is not on this booking.`);
  const optId = String(args.baggage_option_id ?? "").toUpperCase();
  const baggage = { ...s.baggage };
  if (optId === "NONE") {
    delete baggage[tid];
    store.set((st) => ({ ...bump(st), baggage }));
    return { ok: true, traveller_id: tid, removed: true };
  }
  const opt = BAGGAGE_OPTIONS(trip.international).find((b) => b.id === optId);
  if (!opt) return fail("UNKNOWN_BAGGAGE_OPTION", "Use a baggage_option_id from get_baggage_options.");
  baggage[tid] = opt.id;
  store.set((st) => ({ ...bump(st), baggage }));
  return { ok: true, traveller_id: tid, name: travellerName(tid), extra_kg: opt.kg, price: opt.price };
};

/** 7. get_saved_travellers — passport numbers are never included. */
const get_saved_travellers: ToolFn = (store) => {
  const s = store.get();
  return {
    ok: true,
    travellers: TRAVELLERS.map((t) => ({
      traveller_id: t.id,
      name: t.name,
      relation: t.relation,
      age: t.age,
      gender: t.gender,
      passport_on_file: Boolean(s.passports[t.id]),
      passport_expiry: s.passports[t.id]?.expiry ?? null,
    })),
  };
};

/** 8. set_travellers */
const set_travellers: ToolFn = (store, args) => {
  const s = store.get();
  const ids = Array.isArray(args.traveller_ids) ? args.traveller_ids.map(String) : [];
  if (ids.length === 0) return fail("TRAVELLERS_REQUIRED", "Pass traveller_ids from get_saved_travellers.");
  if (ids.length > MAX_PASSENGERS) return fail("TOO_MANY_PASSENGERS", `At most ${MAX_PASSENGERS} travellers.`);
  if (new Set(ids).size !== ids.length) return fail("DUPLICATE_TRAVELLERS", "Each traveller can be added once.");
  const unknown = ids.filter((id) => !TRAVELLERS.some((t) => t.id === id));
  if (unknown.length) return fail("UNKNOWN_TRAVELLER", `Unknown traveller_id: ${unknown.join(", ")}. Only saved travellers can be booked.`);
  if (s.search && s.search.params.passengers !== ids.length)
    return fail("PASSENGER_COUNT_MISMATCH", `The search was for ${s.search.params.passengers} travellers but ${ids.length} were given. Search again with passengers=${ids.length}, or pick ${s.search.params.passengers}.`);

  const baggage = Object.fromEntries(Object.entries(s.baggage).filter(([k]) => ids.includes(k)));
  store.set((st) => ({ ...bump(st), travellerIds: ids, baggage, documents: null, screen: "travellers" }));
  const trip = s.selection?.trip;
  const intl = trip?.mode === "flight" && trip.international;
  return {
    ok: true,
    travellers: ids.map((id) => ({ traveller_id: id, name: travellerName(id) })),
    documents_required: Boolean(intl),
    note: intl ? "International flight: call check_documents next." : undefined,
  };
};

/** 9. check_documents */
const check_documents: ToolFn = (store) => {
  const s = store.get();
  const err = requireSelection(s, null);
  if (err) return err;
  const { trip } = s.selection!;
  if (trip.mode !== "flight" || !trip.international)
    return { ok: true, required: false, note: "Domestic trip: names are enough, no passport needed." };
  if (s.travellerIds.length === 0) return fail("TRAVELLERS_NOT_SET", "Call set_travellers first.");
  const checks = docChecks(s, s.travellerIds, trip.date);
  store.set({ documents: checks, screen: "travellers" });
  const bad = checks.filter((c) => c.status !== "VALID");
  return {
    ok: true,
    required: true,
    all_valid: bad.length === 0,
    travellers: checks.map((c) => ({ traveller_id: c.traveller_id, name: c.name, status: c.status, expiry: c.expiry ?? null })),
    note: bad.length
      ? `Not valid for ${bad.map((b) => b.name).join(", ")}. A passport must be valid 6 months beyond travel. Call open_document_form for each; never ask for the number by voice.`
      : "All passports valid. Remind the user to check visa rules.",
  };
};

/** 10. open_document_form */
const open_document_form: ToolFn = (store, args) => {
  const s = store.get();
  const tid = String(args.traveller_id ?? "");
  if (!TRAVELLERS.some((t) => t.id === tid)) return fail("UNKNOWN_TRAVELLER", "Use a traveller_id from get_saved_travellers.");
  if (s.travellerIds.length && !s.travellerIds.includes(tid))
    return fail("NOT_TRAVELLING", `${travellerName(tid)} is not on this booking.`);
  store.set({ documentFormFor: tid, screen: "travellers" });
  return {
    ok: true,
    status: "FORM_OPEN",
    traveller_id: tid,
    name: travellerName(tid),
    instruction: "Ask the user to fill the passport form on screen. Do not ask for or repeat any numbers. Wait until it is saved, then call check_documents again.",
  };
};

function buildSummary(s: SessionState): BookingSummary | ToolResult {
  const sel = s.selection;
  if (!sel || !s.search) return fail("NO_SELECTION", "Select an option first.");
  const pax = s.search.params.passengers;
  if (s.travellerIds.length === 0) return fail("TRAVELLERS_NOT_SET", "Call set_travellers before the summary.");
  if (s.travellerIds.length !== pax)
    return fail("PASSENGER_COUNT_MISMATCH", `The booking is for ${pax} travellers; ${s.travellerIds.length} are set.`);
  const { trip } = sel;

  if (trip.mode === "bus" && s.seats.length !== pax)
    return fail("SEATS_REQUIRED", `Bus bookings need one seat per traveller (${pax}). Use get_seat_map and choose_seats.`);
  if (trip.mode === "flight" && trip.international) {
    const bad = docChecks(s, s.travellerIds, trip.date).filter((c) => c.status !== "VALID");
    if (bad.length)
      return fail("DOCUMENTS_NOT_VALID", `Passport not valid for ${bad.map((b) => `${b.name} (${b.status})`).join(", ")}. Use open_document_form.`);
  }
  for (const tid of Object.keys(s.baggage))
    if (!s.travellerIds.includes(tid)) return fail("NOT_TRAVELLING", `Baggage was added for ${travellerName(tid)}, who is not travelling.`);

  // Re-check price and seats against inventory, never against what was said earlier.
  const fresh = findOption(sel.optionId, s.today);
  if (!fresh) return fail("OPTION_GONE", "This option is no longer available. Search again.");
  const fare = effectiveFare(s, fresh.trip, sel.trainClass?.class);
  const seatList = seatsFor(s, trip);
  for (const id of s.seats) {
    const seat = seatList.find((x) => x.id === id);
    if (!seat || !seat.free) return fail("SEAT_TAKEN", `Seat ${id} is no longer free. Choose again.`);
  }

  const bagOpts = trip.mode === "flight" ? BAGGAGE_OPTIONS(trip.international) : [];
  const travellers = s.travellerIds.map((tid, i) => {
    const seatId = s.seats[i];
    const seat = seatId ? seatList.find((x) => x.id === seatId) : undefined;
    const bag = s.baggage[tid] ? bagOpts.find((b) => b.id === s.baggage[tid]) : undefined;
    return {
      traveller_id: tid,
      name: travellerName(tid),
      seat: seatId,
      seat_price: seat?.price,
      baggage_kg: bag?.kg,
      baggage_price: bag?.price,
    };
  });

  const lines = [{ label: `Fare x ${pax}`, amount: fare * pax }];
  const seatTotal = travellers.reduce((a, t) => a + (t.seat_price ?? 0), 0);
  if (seatTotal) lines.push({ label: "Seat selection", amount: seatTotal });
  for (const t of travellers) if (t.baggage_price) lines.push({ label: `Extra ${t.baggage_kg} kg (${t.name.split(" ")[0]})`, amount: t.baggage_price });

  const summary: BookingSummary = {
    mode: trip.mode,
    title: trip.mode === "train" ? `${trip.number} ${trip.name}` : `${trip.operator} ${trip.number}`,
    operator: trip.operator,
    number: trip.number,
    route: `${placeText(trip.from)} to ${placeText(trip.to)}`,
    date: trip.date,
    spoken_date: spokenDate(trip.date),
    depart: trip.depart,
    arrive: trip.arrive + (trip.arriveDayOffset ? ` (+${trip.arriveDayOffset})` : ""),
    travellers,
    lines,
    total: lines.reduce((a, l) => a + l.amount, 0),
    international: trip.mode === "flight" && trip.international,
  };
  if (trip.mode === "train") {
    summary.class = sel.trainClass!.class;
    summary.availability = availabilityText(fresh.trainClass!.availability);
    summary.berth_preference = s.berthPreference ?? "NO_PREFERENCE";
  }
  if (trip.mode === "bus") {
    summary.bus_type = busTypeText(trip);
    const bp = trip.boardingPoints.find((p) => p.id === sel.boardingPointId);
    const dp = trip.droppingPoints.find((p) => p.id === sel.droppingPointId);
    summary.boarding_point = bp ? `${bp.name} at ${bp.time}` : undefined;
    summary.dropping_point = dp ? `${dp.name} at ${dp.time}` : undefined;
  }
  return summary;
}

function buildCheckInSummary(s: SessionState, bookingId: string, ids: string[]): CheckInSummary | ToolResult {
  const b = s.bookings.find((x) => x.id === bookingId);
  if (!b) return fail("UNKNOWN_BOOKING", "Use a booking_id from get_my_bookings.");
  if (b.mode !== "flight") return fail("NOT_A_FLIGHT", "Web check-in is only for flights.");
  if (ids.length === 0) return fail("TRAVELLERS_REQUIRED", "Pass traveller_ids to check in.");
  const notOn = ids.filter((id) => !b.travellers.some((t) => t.traveller_id === id));
  if (notOn.length) return fail("NOT_ON_BOOKING", `${notOn.map(travellerName).join(", ")} not on this booking.`);
  return {
    booking_id: b.id,
    traveller_ids: ids,
    flight: `${b.operator} ${b.number}`,
    route: `${placeText(b.from)} to ${placeText(b.to)}`,
    date: spokenDate(b.date),
    depart: b.depart,
    travellers: ids.map((id) => {
      const t = b.travellers.find((x) => x.traveller_id === id)!;
      return { traveller_id: id, name: t.name, seat: t.seat ?? null };
    }),
  };
}

/** 11. show_booking_summary — also renders the check-in read-back when booking_id is passed. */
const show_booking_summary: ToolFn = (store, args) => {
  const s = store.get();
  // Check-in read-back only for a real existing booking. Models sometimes pass the trip's
  // option id here; treat anything else as a request for the normal booking summary.
  if (args.booking_id && s.bookings.some((b) => b.id === String(args.booking_id))) {
    const ids = Array.isArray(args.traveller_ids) ? args.traveller_ids.map(String) : [];
    const cis = buildCheckInSummary(s, String(args.booking_id), ids);
    if ("ok" in cis) return cis;
    const b = s.bookings.find((x) => x.id === cis.booking_id)!;
    const status = checkInStatus(s, b);
    if (status.status !== "OPEN")
      return fail("CHECK_IN_NOT_OPEN", status.status === "NOT_OPEN" ? `Check-in opens ${status.opens_at}.` : `Check-in is ${status.status.toLowerCase().replace("_", " ")}.`);
    const version = s.checkInVersion + 1;
    store.set({ checkInSummary: { version, data: cis }, checkInVersion: version, screen: "checkin" });
    return { ok: true, kind: "check_in", ...cis, ask: "Shall I check you in?" };
  }

  const summary = buildSummary(s);
  if ("ok" in summary) return summary;
  store.set((st) => ({ summary: { version: st.cartVersion, data: summary }, screen: "summary" }));
  return {
    ok: true,
    kind: "booking",
    summary,
    ask: "Read this back in full (mode, operator and number, route, date and time, seats, add-ons, travellers, total), then ask: Shall I take you to payment?",
  };
};

/** 12. show_payment_screen */
const show_payment_screen: ToolFn = (store, args) => {
  const s = store.get();
  if (!s.summary) return fail("SUMMARY_REQUIRED", "Call show_booking_summary and read it back first.");
  if (s.summary.version !== s.cartVersion)
    return fail("SUMMARY_STALE", "Something changed after the last summary. Call show_booking_summary and read it back again.");
  if (!isExplicitYes(args.confirmation_phrase))
    return fail("NO_EXPLICIT_YES", "Payment needs a clear yes from the user. Pass their exact words as confirmation_phrase.");

  // Re-validate everything at the last step, in case state moved underneath.
  const again = buildSummary(s);
  if ("ok" in again) return again;
  if (again.total !== s.summary.data.total) {
    store.set({ summary: null });
    return fail("PRICE_CHANGED", `The total changed from Rs ${s.summary.data.total} to Rs ${again.total}. Read back the new summary and ask again.`);
  }

  store.set({ payment: { amount: again.total, summary: again }, screen: "payment" });
  return {
    ok: true,
    status: "PAYMENT_SCREEN_OPEN",
    amount: again.total,
    instruction: "Tell the user the payment screen is open and to pay there. Do NOT say the trip is booked until the app confirms." + (again.international ? " Remind them to check visa rules." : ""),
  };
};

/** 13. get_my_bookings */
const get_my_bookings: ToolFn = (store) => {
  const s = store.get();
  store.set({ screen: "bookings" });
  const upcoming = s.bookings.filter((b) => b.date >= s.today);
  return {
    ok: true,
    bookings: upcoming.map((b) => ({
      booking_id: b.id,
      pnr: b.pnr,
      mode: b.mode,
      title: `${b.operator} ${b.number}`,
      route: `${placeText(b.from)} to ${placeText(b.to)}`,
      date: spokenDate(b.date),
      depart: b.depart,
      status: b.status,
      international: b.international,
      travellers: b.travellers.map((t) => ({ traveller_id: t.traveller_id, name: t.name, seat: t.seat ?? null, checked_in: Boolean(t.checked_in) })),
      check_in: checkInStatus(s, b),
    })),
  };
};

/** 14. web_check_in */
const web_check_in: ToolFn = (store, args) => {
  const s = store.get();
  const bookingId = String(args.booking_id ?? "");
  const ids = Array.isArray(args.traveller_ids) ? args.traveller_ids.map(String) : [];
  const cis = buildCheckInSummary(s, bookingId, ids);
  if ("ok" in cis) return cis;
  const b = s.bookings.find((x) => x.id === bookingId)!;

  const status = checkInStatus(s, b);
  if (status.status === "NOT_OPEN")
    return fail("CHECK_IN_NOT_OPEN", `Check-in opens ${status.opens_at}. Offer a reminder.`);
  if (status.status !== "OPEN") return fail("CHECK_IN_CLOSED", `Check-in is ${status.status.toLowerCase().replace("_", " ")}.`);

  const sum = s.checkInSummary;
  const sameSet = (a: string[], c: string[]) => a.length === c.length && a.every((x) => c.includes(x));
  if (!sum || sum.version !== s.checkInVersion || sum.data.booking_id !== bookingId || !sameSet(sum.data.traveller_ids, ids))
    return fail("CHECKIN_SUMMARY_REQUIRED", "Call show_booking_summary with this booking_id and traveller_ids and read it back first.");
  if (!isExplicitYes(args.confirmation_phrase))
    return fail("NO_EXPLICIT_YES", "Check-in needs a clear yes. Pass the user's exact words as confirmation_phrase.");

  if (b.international) {
    const bad = docChecks(s, ids, b.date).filter((c) => c.status !== "VALID");
    if (bad.length) return fail("DOCUMENTS_NOT_VALID", `Passport not valid for ${bad.map((x) => x.name).join(", ")}.`);
  }

  // Assign free seats to anyone without one: free window/aisle first, never a paid seat silently.
  const found = findOption(b.option_id, s.today);
  const used = new Set(b.travellers.map((t) => t.seat).filter(Boolean) as string[]);
  const freeSeats = found ? seatsFor(s, found.trip).filter((x) => x.free && x.price === 0 && !used.has(x.id) && x.row > 10) : [];
  freeSeats.sort((a, c) => (a.types[0] === "middle" ? 1 : 0) - (c.types[0] === "middle" ? 1 : 0) || a.row - c.row);

  const updatedTravellers = b.travellers.map((t) => {
    if (!ids.includes(t.traveller_id)) return t;
    const seat = t.seat ?? freeSeats.shift()?.id ?? "Assigned at airport";
    return { ...t, seat, checked_in: true };
  });
  const updated: Booking = { ...b, travellers: updatedTravellers };
  const boarding = toMinutes(b.depart) - 45;
  const passes: BoardingPass[] = updatedTravellers
    .filter((t) => ids.includes(t.traveller_id))
    .map((t, i) => ({
      booking_id: b.id,
      traveller_id: t.traveller_id,
      name: t.name,
      flight: `${b.operator} ${b.number}`,
      from: b.from.code,
      to: b.to.code,
      date: b.date,
      depart: b.depart,
      boarding: `${String(Math.floor(((boarding + 1440) % 1440) / 60)).padStart(2, "0")}:${String((boarding + 1440) % 60).padStart(2, "0")}`,
      gate: `${(hash(b.id) % 40) + 1}`,
      seat: t.seat!,
      sequence: 40 + (hash(b.id) % 60) + i,
    }));

  store.set((st) => ({
    bookings: st.bookings.map((x) => (x.id === b.id ? updated : x)),
    boardingPasses: passes,
    checkInSummary: null,
    screen: "boarding-pass",
  }));
  return {
    ok: true,
    status: "CHECKED_IN",
    boarding_passes: passes.map((p) => ({ name: p.name, seat: p.seat, gate: p.gate, boarding: p.boarding })),
    instruction: b.international ? "Boarding passes are on screen. Remind the user to check visa rules." : "Boarding passes are on screen.",
  };
};

/** 15. handoff_to_manual */
const handoff_to_manual: ToolFn = (store, args) => {
  const s = store.get();
  const reason = String(args.reason ?? "user request");
  const prefill: Record<string, unknown> = {};
  if (s.search) {
    prefill.mode = s.search.params.mode;
    prefill.from = s.search.from;
    prefill.to = s.search.to;
    prefill.date = s.search.params.date;
    prefill.passengers = s.search.params.passengers;
  }
  else if (s.lastSearchAttempt) {
    for (const [k, v] of Object.entries(s.lastSearchAttempt)) if (v != null && v !== "") prefill[k] = v;
  }
  if (s.selection) prefill.option_id = s.selection.optionId;
  if (s.travellerIds.length) prefill.travellers = s.travellerIds.map(travellerName);
  store.set({ manual: { reason, prefill }, screen: "manual" });
  return { ok: true, status: "MANUAL_SCREEN_OPEN", prefill };
};

export const TOOLS: Record<string, ToolFn> = {
  search_trips,
  select_option,
  get_seat_map,
  choose_seats,
  get_baggage_options,
  add_baggage,
  get_saved_travellers,
  set_travellers,
  check_documents,
  open_document_form,
  show_booking_summary,
  show_payment_screen,
  get_my_bookings,
  web_check_in,
  handoff_to_manual,
};

export type ToolName = keyof typeof TOOLS;

/** Runs a tool, catches crashes, and logs the call (args + result) for evals. */
export function runTool(store: Store, name: string, args: Args = {}, source: "agent" | "ui" = "agent"): ToolResult {
  const fn = TOOLS[name];
  let result: ToolResult;
  try {
    // Taps on the screen are the user's own choice; tools that care read args.__ui.
    result = fn ? fn(store, source === "ui" ? { ...(args ?? {}), __ui: true } : args ?? {}) : fail("UNKNOWN_TOOL", `No tool named ${name}.`);
  } catch (e) {
    result = fail("TOOL_ERROR", e instanceof Error ? e.message : String(e));
  }
  store.set((st) => ({ log: [...st.log, { at: new Date().toISOString(), source, tool: name, args, result }] }));
  return result;
}

// ---------- app-only actions (screen, never exposed to the agent) ----------

/** Seats for the selected bus/flight, including seats taken mid-session. For rendering the map. */
export function seatView(s: SessionState): Seat[] {
  return s.selection ? seatsFor(s, s.selection.trip) : [];
}

const PASSPORT_RE = /^[A-Z][0-9]{7}$/;

/** Saves a passport typed into the on-screen form. Returns status only, never the number. */
export function savePassport(store: Store, travellerId: string, input: Passport): ToolResult {
  const s = store.get();
  const number = input.number.toUpperCase().replace(/\s+/g, "");
  if (!PASSPORT_RE.test(number)) return fail("INVALID_PASSPORT_NUMBER", "Passport number should be 1 letter and 7 digits.");
  if (!isValidDate(input.expiry) || input.expiry <= s.today) return fail("INVALID_EXPIRY", "Enter a future expiry date.");
  const passports = { ...s.passports, [travellerId]: { number, expiry: input.expiry, nationality: input.nationality || "IN" } };
  const trip = s.selection?.trip;
  const status = trip ? passportStatus(passports[travellerId], trip.date, s.today) : "VALID";
  store.set((st) => ({
    passports,
    documentFormFor: null,
    documents: trip && trip.mode === "flight" && trip.international ? docChecks({ ...st, passports }, st.travellerIds, trip.date) : st.documents,
    log: [...st.log, { at: new Date().toISOString(), source: "ui", tool: "passport_form_saved", args: { traveller_id: travellerId }, result: { status } }],
  }));
  return { ok: true, traveller_id: travellerId, status };
}

/** The user tapped Pay on the fake pay screen. Creates the booking. */
export function completePayment(store: Store): ToolResult {
  const s = store.get();
  if (!s.payment || !s.summary || s.summary.version !== s.cartVersion) return fail("PAYMENT_NOT_OPEN", "Payment screen is not open.");
  const sel = s.selection!;
  const sum = s.payment.summary;
  const id = `BK${2000 + s.bookings.length}`;
  const status = sum.mode === "train" ? (sum.availability!.startsWith("AVAILABLE") ? "CONFIRMED" : sum.availability!) : "CONFIRMED";
  const trip = sel.trip;
  const booking: Booking = {
    id,
    pnr: sum.mode === "train" ? String(4000000000 + (hash(id + sel.optionId) % 999999999)) : makePnr(id + sel.optionId),
    mode: sum.mode,
    option_id: sel.optionId,
    operator: trip.operator,
    number: trip.number,
    from: trip.from,
    to: trip.to,
    date: trip.date,
    depart: trip.depart,
    arrive: trip.arrive,
    international: sum.international,
    travellers: sum.travellers.map((t) => ({
      traveller_id: t.traveller_id,
      name: t.name,
      seat: t.seat,
      baggage_kg: t.baggage_kg,
      berth: sum.mode === "train" ? sum.berth_preference : undefined,
    })),
    total: sum.total,
    status,
    boardingPoint: sum.boarding_point,
    bookedAt: s.today,
  };
  store.set((st) => ({
    bookings: [...st.bookings, booking],
    lastBookingId: id,
    payment: null,
    summary: null,
    selection: null,
    seats: [],
    baggage: {},
    berthPreference: null,
    cartVersion: st.cartVersion + 1,
    screen: "confirmed",
    log: [...st.log, { at: new Date().toISOString(), source: "ui", tool: "payment_completed", args: {}, result: { booking_id: id, total: booking.total } }],
  }));
  return { ok: true, booking_id: id, pnr: booking.pnr, status };
}

