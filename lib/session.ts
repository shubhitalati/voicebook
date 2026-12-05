// Session state shared by the tools and the screens. The tools are the only code
// that changes booking state; screens read it and call tools on taps, so a tap and a
// voice command take exactly the same path (and hit the same guardrails).

import type {
  BerthPreference,
  BoardingPass,
  Booking,
  Mode,
  Passport,
  TrainClassFare,
  Trip,
} from "./types";
import { initialBookings, initialPassports } from "./data/people";
import { localToday } from "./util";

export type Screen =
  | "home"
  | "results"
  | "seats"
  | "baggage"
  | "travellers"
  | "summary"
  | "payment"
  | "confirmed"
  | "bookings"
  | "checkin"
  | "boarding-pass"
  | "manual";

export interface SearchFilters {
  stops?: number; // max stops: 0 = non-stop only, 1 = up to 1 stop
  time_window?: "morning" | "afternoon" | "evening" | "night";
  depart_after?: string; // HH:MM
  depart_before?: string; // HH:MM
  class?: string; // train class
  bus_type?: string; // "ac", "non_ac", "sleeper", "seater", "ac_sleeper", ...
  airline?: string;
  operator?: string;
  train?: string; // name or number
  max_price?: number;
  min_rating?: number;
  sort?: "price" | "departure" | "duration" | "rating";
}

export interface SearchParams {
  mode: Mode;
  origin: string;
  destination: string;
  date: string;
  passengers: number;
  filters: SearchFilters;
}

export interface SearchState {
  params: SearchParams;
  from: string; // canonical city
  to: string;
  trips: Trip[]; // up to 5 shown
  totalMatches: number;
  soldOut: boolean;
}

export interface Selection {
  optionId: string;
  trip: Trip;
  trainClass?: TrainClassFare;
  fare: number; // per traveller, after any re-pricing
  boardingPointId?: string;
  droppingPointId?: string;
  /** True once the user picked a boarding point (voice or the Seats screen); false while it is the default. */
  boardingChosen?: boolean;
  /** userTurn when this option was selected. */
  selectedTurn?: number;
}

export type DocStatus = "VALID" | "MISSING" | "EXPIRING" | "EXPIRED";

export interface DocCheck {
  traveller_id: string;
  name: string;
  status: DocStatus;
  expiry?: string;
}

export interface SummaryLine {
  label: string;
  amount: number;
}

export interface BookingSummary {
  mode: Mode;
  title: string; // "IndiGo 6E 1451" / "12413 Jaipur SF Express"
  operator: string;
  number: string;
  route: string; // "Mumbai (BOM) to Dubai (DXB)"
  date: string;
  spoken_date: string;
  depart: string;
  arrive: string;
  class?: string;
  availability?: string;
  bus_type?: string;
  boarding_point?: string;
  dropping_point?: string;
  travellers: {
    traveller_id: string;
    name: string;
    seat?: string;
    seat_price?: number;
    baggage_kg?: number;
    baggage_price?: number;
  }[];
  berth_preference?: string;
  lines: SummaryLine[];
  total: number;
  international: boolean;
}

export interface CheckInSummary {
  booking_id: string;
  traveller_ids: string[];
  flight: string;
  route: string;
  date: string;
  depart: string;
  travellers: { traveller_id: string; name: string; seat: string | null }[];
}

export interface ToolLogEntry {
  at: string;
  source: "agent" | "ui";
  tool: string;
  args: unknown;
  result: unknown;
}

export interface SessionState {
  today: string; // YYYY-MM-DD
  now: string; // YYYY-MM-DDTHH:MM local, for check-in windows
  /** Counts the user's voice/text turns; with lastUserText it tells a user's choice from the model's guess. */
  userTurn?: number;
  lastUserText?: string;
  screen: Screen;
  search: SearchState | null;
  selection: Selection | null;
  seats: string[]; // held seat ids, in traveller order
  berthPreference: BerthPreference | null;
  baggage: Record<string, string>; // traveller_id -> baggage option id
  travellerIds: string[];
  passports: Record<string, Passport>;
  documents: DocCheck[] | null;
  documentFormFor: string | null;
  cartVersion: number; // bumped on every change to what would be paid for
  summary: { version: number; data: BookingSummary } | null;
  payment: { amount: number; summary: BookingSummary } | null;
  bookings: Booking[];
  lastBookingId: string | null;
  checkInSummary: { version: number; data: CheckInSummary } | null;
  checkInVersion: number;
  boardingPasses: BoardingPass[] | null;
  manual: { reason: string; prefill: Record<string, unknown> } | null;
  /** What the user last asked to search for, even if the search failed (for handoff prefill). */
  lastSearchAttempt: Record<string, unknown> | null;
  fareRiseApplied: string[]; // option ids already re-priced this session
  takenSeats: Record<string, string[]>; // option id -> seats taken mid-session
  log: ToolLogEntry[];
}

export function nowLocal(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${localToday(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function initialState(today: string = localToday(), now?: string): SessionState {
  return {
    today,
    now: now ?? `${today}T10:00`,
    screen: "home",
    search: null,
    selection: null,
    seats: [],
    berthPreference: null,
    baggage: {},
    travellerIds: [],
    passports: initialPassports(today),
    documents: null,
    documentFormFor: null,
    cartVersion: 0,
    summary: null,
    payment: null,
    bookings: initialBookings(today),
    lastBookingId: null,
    checkInSummary: null,
    checkInVersion: 0,
    boardingPasses: null,
    manual: null,
    lastSearchAttempt: null,
    fareRiseApplied: [],
    takenSeats: {},
    log: [],
  };
}

// ---- A tiny external store (works with React's useSyncExternalStore) ----

export interface Store {
  get(): SessionState;
  set(patch: Partial<SessionState> | ((s: SessionState) => Partial<SessionState>)): void;
  subscribe(fn: () => void): () => void;
  reset(state?: SessionState): void;
}

export function createStore(initial: SessionState): Store {
  let state = initial;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    get: () => state,
    set(patch) {
      const p = typeof patch === "function" ? patch(state) : patch;
      state = { ...state, ...p };
      emit();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    reset(s) {
      state = s ?? initialState();
      emit();
    },
  };
}
