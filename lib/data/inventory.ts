// Mock inventory for trains, buses and flights.
// Schedules are fixed templates; fares, availability and seat maps are generated
// deterministically from (trip, date), so the same request always returns the same
// data. All of it is relative to "today", covering the next 30 days.

import type {
  Availability,
  BaggageOption,
  BusTrip,
  FlightTrip,
  Mode,
  Seat,
  SeatMap,
  TrainClass,
  TrainClassFare,
  TrainTrip,
  Trip,
} from "../types";
import { diffDays, fromMinutes, int, rng, roundTo, toMinutes } from "../util";
import { AIRPORTS, STATIONS, busPlace } from "./places";

export const BOOKING_WINDOW_DAYS = 30;

// ---------- Special cases the PRD asks the seed to include ----------

/** Every bus on this route is sold out on today + offset. */
export const SOLD_OUT = { mode: "bus" as Mode, from: "Mumbai", to: "Goa", dayOffset: 12 };
/** This flight's fare rises by `amount` the first time it is selected in a session. */
export const FARE_RISE = { number: "AI 803", amount: 450 };
/** This seat looks free on the map but is taken when the user tries to hold it. */
export const TRAP_SEAT = { number: "6E 2011", seat: "10A" };
/** Fixed train availabilities, so waitlist and RAC read-outs are testable. */
const FORCED_AVAILABILITY: Record<string, Availability> = {
  "12413-3A": { kind: "RAC", n: 4 },
  "12229-SL": { kind: "WL", n: 12 },
};

// ---------- Trains ----------

interface TrainTemplate {
  number: string;
  name: string;
  from: string; // station code
  to: string;
  depart: string;
  durationMin: number;
  classes: TrainClass[];
  km: number;
}

const TRAIN_FORWARD: TrainTemplate[] = [
  // Delhi - Jaipur
  { number: "12015", name: "Ajmer Shatabdi", from: "NDLS", to: "JP", depart: "06:10", durationMin: 265, classes: ["CC"], km: 303 },
  { number: "12915", name: "Ashram Express", from: "NDLS", to: "JP", depart: "07:20", durationMin: 320, classes: ["SL", "3A", "2A"], km: 303 },
  { number: "12413", name: "Jaipur SF Express", from: "NDLS", to: "JP", depart: "21:40", durationMin: 310, classes: ["SL", "3A", "2A"], km: 303 },
  { number: "12957", name: "Swarna Jayanti Rajdhani", from: "NDLS", to: "JP", depart: "19:55", durationMin: 280, classes: ["3A", "2A", "1A"], km: 303 },
  // Delhi - Lucknow
  { number: "12003", name: "Lucknow Shatabdi", from: "NDLS", to: "LKO", depart: "06:10", durationMin: 390, classes: ["CC"], km: 512 },
  { number: "12229", name: "Lucknow Mail", from: "NDLS", to: "LKO", depart: "22:00", durationMin: 520, classes: ["SL", "3A", "2A", "1A"], km: 512 },
  { number: "12429", name: "Lucknow AC SF", from: "NDLS", to: "LKO", depart: "20:50", durationMin: 525, classes: ["3A", "2A"], km: 512 },
  { number: "12419", name: "Gomti Express", from: "NDLS", to: "LKO", depart: "12:20", durationMin: 535, classes: ["SL", "3A"], km: 512 },
  // Mumbai - Pune
  { number: "12127", name: "Pune Intercity", from: "CSMT", to: "PUNE", depart: "06:40", durationMin: 195, classes: ["CC"], km: 192 },
  { number: "11007", name: "Deccan Express", from: "CSMT", to: "PUNE", depart: "07:00", durationMin: 205, classes: ["SL", "CC"], km: 192 },
  { number: "11301", name: "Udyan Express", from: "CSMT", to: "PUNE", depart: "08:10", durationMin: 220, classes: ["SL", "3A"], km: 192 },
  { number: "12123", name: "Deccan Queen", from: "CSMT", to: "PUNE", depart: "17:10", durationMin: 190, classes: ["CC"], km: 192 },
  // Bengaluru - Chennai
  { number: "12027", name: "Chennai Shatabdi", from: "SBC", to: "MAS", depart: "06:00", durationMin: 300, classes: ["CC"], km: 362 },
  { number: "12607", name: "Lalbagh Express", from: "SBC", to: "MAS", depart: "06:30", durationMin: 340, classes: ["SL", "CC"], km: 362 },
  { number: "12639", name: "Brindavan Express", from: "SBC", to: "MAS", depart: "15:00", durationMin: 360, classes: ["SL", "CC"], km: 362 },
  { number: "12657", name: "Chennai Mail", from: "SBC", to: "MAS", depart: "22:40", durationMin: 380, classes: ["SL", "3A", "2A", "1A"], km: 362 },
  // Mumbai - Ahmedabad
  { number: "12009", name: "Ahmedabad Shatabdi", from: "BCT", to: "ADI", depart: "06:20", durationMin: 385, classes: ["CC"], km: 492 },
  { number: "22953", name: "Gujarat SF Express", from: "BCT", to: "ADI", depart: "05:45", durationMin: 500, classes: ["SL", "3A"], km: 492 },
  { number: "12933", name: "Karnavati Express", from: "BCT", to: "ADI", depart: "13:40", durationMin: 450, classes: ["SL", "CC"], km: 492 },
  { number: "12901", name: "Gujarat Mail", from: "BCT", to: "ADI", depart: "21:55", durationMin: 490, classes: ["SL", "3A", "2A", "1A"], km: 492 },
  // Delhi - Kochi (Ernakulam)
  { number: "12618", name: "Mangala Lakshadweep Express", from: "NZM", to: "ERS", depart: "05:40", durationMin: 2810, classes: ["SL", "3A", "2A"], km: 2770 },
  { number: "12626", name: "Kerala Express", from: "NDLS", to: "ERS", depart: "20:10", durationMin: 2760, classes: ["SL", "3A", "2A"], km: 2780 },
  { number: "22656", name: "Ernakulam SF Express", from: "NZM", to: "ERS", depart: "13:40", durationMin: 2690, classes: ["SL", "3A", "2A", "1A"], km: 2770 },
  // Delhi - Thiruvananthapuram
  { number: "12432", name: "Thiruvananthapuram Rajdhani", from: "NZM", to: "TVC", depart: "06:16", durationMin: 2650, classes: ["3A", "2A", "1A"], km: 3000 },
  { number: "12644", name: "Swarna Jayanti Express", from: "NZM", to: "TVC", depart: "05:20", durationMin: 3150, classes: ["SL", "3A", "2A"], km: 3000 },
  // Delhi - Indore
  { number: "20958", name: "Indore Vande Bharat", from: "NDLS", to: "INDB", depart: "06:00", durationMin: 510, classes: ["CC"], km: 820 },
  { number: "12416", name: "Indore Intercity Express", from: "NDLS", to: "INDB", depart: "23:20", durationMin: 840, classes: ["SL", "3A", "2A", "1A"], km: 820 },
  { number: "12974", name: "Indore Duronto", from: "NZM", to: "INDB", depart: "22:40", durationMin: 720, classes: ["3A", "2A", "1A"], km: 820 },
];

const PER_KM: Record<TrainClass, number> = { SL: 0.6, "3A": 1.55, "2A": 2.25, "1A": 3.7, CC: 1.35 };
const MIN_FARE: Record<TrainClass, number> = { SL: 180, "3A": 520, "2A": 760, "1A": 1250, CC: 450 };

/** Indian Railways fares taper with distance; beyond 1,000 km each km counts for less. */
function effectiveKm(km: number): number {
  return km <= 1000 ? km : 1000 + (km - 1000) * 0.45;
}

function reverseTrainNumber(n: string): string {
  const num = Number(n);
  return String(num % 2 === 1 ? num + 1 : num - 1);
}

const TRAIN_TEMPLATES: TrainTemplate[] = TRAIN_FORWARD.flatMap((t) => [
  t,
  {
    ...t,
    number: reverseTrainNumber(t.number),
    from: t.to,
    to: t.from,
    depart: fromMinutes(toMinutes(t.depart) + (t.durationMin > 400 ? 30 : 8 * 60 + 20)),
  },
]);

function trainAvailability(number: string, cls: TrainClass, date: string, daysAhead: number): Availability {
  const forced = FORCED_AVAILABILITY[`${number}-${cls}`];
  if (forced) return forced;
  const r = rng(`avail-${number}-${cls}-${date}`);
  const tight = daysAhead <= 2 ? 0.35 : daysAhead <= 7 ? 0.15 : 0;
  const x = r() + tight * r();
  if (x < 0.62) return { kind: "AVAILABLE", n: int(r, 2, cls === "1A" ? 18 : 140) };
  if (x < 0.8) return { kind: "RAC", n: int(r, 1, 28) };
  return { kind: "WL", n: int(r, 1, 58) };
}

function buildTrain(t: TrainTemplate, date: string, today: string): TrainTrip {
  const daysAhead = diffDays(date, today);
  const r = rng(`fare-${t.number}-${date}`);
  const surge = 1 + r() * 0.08;
  const id = `TR-${t.number}-${date}`;
  const classes: TrainClassFare[] = t.classes.map((cls) => ({
    option_id: `${id}-${cls}`,
    class: cls,
    fare: roundTo(Math.max(MIN_FARE[cls], effectiveKm(t.km) * PER_KM[cls]) * surge, 5),
    availability: trainAvailability(t.number, cls, date, daysAhead),
  }));
  const dep = toMinutes(t.depart);
  return {
    id,
    mode: "train",
    operator: "Indian Railways",
    number: t.number,
    name: t.name,
    from: STATIONS[t.from],
    to: STATIONS[t.to],
    date,
    depart: t.depart,
    arrive: fromMinutes(dep + t.durationMin),
    arriveDayOffset: Math.floor((dep + t.durationMin) / 1440),
    durationMin: t.durationMin,
    classes,
  };
}

// ---------- Buses ----------

interface BusRoute {
  from: string;
  to: string;
  durationMin: number;
  baseFare: number;
  departs: string[];
  boarding: string[];
  dropping: string[];
}

const BUS_OPERATORS = [
  { name: "BlueHills Travels", code: "BH" },
  { name: "Konkan Star Lines", code: "KS" },
  { name: "Royal Cruiser", code: "RC" },
  { name: "Sapphire Sleepers", code: "SS" },
];

const BUS_TYPES: { ac: boolean; sleeper: boolean; factor: number }[] = [
  { ac: true, sleeper: true, factor: 1.6 },
  { ac: true, sleeper: false, factor: 1.15 },
  { ac: false, sleeper: true, factor: 1.05 },
  { ac: true, sleeper: true, factor: 1.75 },
  { ac: false, sleeper: false, factor: 0.8 },
];

const BUS_POINTS: Record<string, string[]> = {
  Bengaluru: ["Majestic", "Silk Board", "Electronic City"],
  Hyderabad: ["Miyapur", "Ameerpet", "LB Nagar"],
  Mumbai: ["Dadar East", "Sion", "Borivali"],
  Goa: ["Panaji Kadamba", "Mapusa", "Margao"],
  Delhi: ["Kashmere Gate ISBT", "Majnu ka Tilla", "Dhaula Kuan"],
  Manali: ["Manali Private Bus Stand", "Kullu", "Patlikuhal"],
  Pune: ["Swargate", "Wakad", "Katraj"],
  Chennai: ["Koyambedu", "Guindy", "Tambaram"],
};

const BUS_ROUTES: BusRoute[] = [
  { from: "Bengaluru", to: "Hyderabad", durationMin: 570, baseFare: 950, departs: ["19:00", "20:30", "21:15", "22:00", "23:00"] },
  { from: "Mumbai", to: "Goa", durationMin: 660, baseFare: 900, departs: ["18:30", "19:45", "20:30", "21:30", "22:15"] },
  { from: "Delhi", to: "Manali", durationMin: 780, baseFare: 1100, departs: ["16:30", "17:30", "18:15", "19:00", "20:00"] },
  { from: "Pune", to: "Bengaluru", durationMin: 840, baseFare: 1200, departs: ["15:30", "17:00", "18:00", "19:30", "20:45"] },
  { from: "Chennai", to: "Bengaluru", durationMin: 360, baseFare: 600, departs: ["06:30", "14:00", "21:30", "22:30", "23:15"] },
].map((r) => ({ ...r, boarding: BUS_POINTS[r.from], dropping: BUS_POINTS[r.to] }));

function busRoutes(): BusRoute[] {
  return BUS_ROUTES.flatMap((r) => [
    r,
    { ...r, from: r.to, to: r.from, boarding: r.dropping, dropping: r.boarding },
  ]);
}

function isSoldOut(mode: Mode, from: string, to: string, date: string, today: string) {
  return (
    mode === SOLD_OUT.mode &&
    from === SOLD_OUT.from &&
    to === SOLD_OUT.to &&
    diffDays(date, today) === SOLD_OUT.dayOffset
  );
}

function buildBuses(route: BusRoute, routeIdx: number, date: string, today: string): BusTrip[] {
  const soldOut = isSoldOut("bus", route.from, route.to, date, today);
  return route.departs.map((depart, i) => {
    const op = BUS_OPERATORS[(i + routeIdx) % BUS_OPERATORS.length];
    const type = BUS_TYPES[i];
    const number = `${op.code}-${100 + routeIdx * 10 + i}`;
    const id = `BS-${number}-${date}`;
    const r = rng(`bus-${id}`);
    const dep = toMinutes(depart);
    const dur = route.durationMin + int(r, -20, 40);
    const map = busSeatMap(id, type.sleeper, soldOut);
    const step = Math.round(dur / 4);
    return {
      id,
      mode: "bus",
      operator: op.name,
      number,
      from: busPlace(route.from),
      to: busPlace(route.to),
      date,
      depart,
      arrive: fromMinutes(dep + dur),
      arriveDayOffset: Math.floor((dep + dur) / 1440),
      durationMin: dur,
      ac: type.ac,
      sleeper: type.sleeper,
      rating: Math.round((3.6 + r() * 1.2) * 10) / 10,
      fare: roundTo(route.baseFare * type.factor * (0.92 + r() * 0.2), 10),
      seatsLeft: map.seats.filter((s) => s.free).length,
      boardingPoints: route.boarding.map((name, j) => ({
        id: `BP${j + 1}`,
        name,
        time: fromMinutes(dep + j * 25),
      })),
      droppingPoints: route.dropping.map((name, j) => ({
        id: `DP${j + 1}`,
        name,
        time: fromMinutes(dep + dur - step + j * 20),
      })),
    };
  });
}

function busSeatMap(id: string, sleeper: boolean, soldOut: boolean): SeatMap {
  const r = rng(`busmap-${id}`);
  const occupancy = 0.35 + r() * 0.35;
  const seats: Seat[] = [];
  if (sleeper) {
    // 2 decks x 5 rows x 3 cols. Col 0 = single berth (window), cols 1-2 = double (2 = window).
    for (const deck of ["lower", "upper"] as const) {
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 3; col++) {
          const n = row * 3 + col + 1;
          const types: Seat["types"] = [deck];
          if (col === 0) types.push("single", "window");
          else if (col === 2) types.push("window");
          else types.push("aisle");
          seats.push({
            id: `${deck === "lower" ? "L" : "U"}${n}`,
            row,
            col,
            deck,
            types,
            price: 0,
            free: !soldOut && r() > occupancy,
          });
        }
      }
    }
    return { kind: "bus-sleeper", cols: 3, rows: 5, seats };
  }
  // 2+2 seater, 10 rows.
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 4; col++) {
      seats.push({
        id: String(row * 4 + col + 1),
        row,
        col,
        types: [col === 0 || col === 3 ? "window" : "aisle"],
        price: 0,
        free: !soldOut && r() > occupancy,
      });
    }
  }
  return { kind: "bus-seater", cols: 4, rows: 10, seats };
}

// ---------- Flights ----------

interface FlightTemplate {
  airline: string;
  number: string;
  from: string; // airport code
  to: string;
  depart: string;
  durationMin: number;
  via?: string;
}

const AIRLINES: Record<string, string> = {
  "6E": "IndiGo",
  AI: "Air India",
  QP: "Akasa Air",
  SG: "SpiceJet",
  IX: "Air India Express",
  EK: "Emirates",
  SQ: "Singapore Airlines",
  BA: "British Airways",
};

function ft(number: string, from: string, to: string, depart: string, durationMin: number, via?: string): FlightTemplate {
  return { airline: AIRLINES[number.split(" ")[0]], number, from, to, depart, durationMin, via };
}

const FLIGHT_FORWARD: FlightTemplate[] = [
  // Delhi - Mumbai
  ft("6E 2011", "DEL", "BOM", "06:00", 130),
  ft("AI 805", "DEL", "BOM", "08:00", 135),
  ft("6E 5329", "DEL", "BOM", "09:15", 280, "AMD"),
  ft("QP 1121", "DEL", "BOM", "11:30", 130),
  ft("SG 8169", "DEL", "BOM", "17:45", 140),
  // Delhi - Bengaluru
  ft("AI 803", "DEL", "BLR", "06:30", 170),
  ft("6E 6217", "DEL", "BLR", "07:40", 325, "HYD"),
  ft("6E 2131", "DEL", "BLR", "09:10", 165),
  ft("QP 1309", "DEL", "BLR", "14:20", 170),
  ft("IX 2741", "DEL", "BLR", "20:15", 175),
  // Mumbai - Bengaluru
  ft("6E 5308", "BOM", "BLR", "07:10", 105),
  ft("AI 639", "BOM", "BLR", "10:15", 110),
  ft("SG 501", "BOM", "BLR", "12:00", 230, "GOI"),
  ft("QP 1503", "BOM", "BLR", "18:30", 105),
  // Delhi - Kolkata
  ft("6E 2041", "DEL", "CCU", "06:15", 140),
  ft("IX 1193", "DEL", "CCU", "08:30", 275, "LKO"),
  ft("AI 763", "DEL", "CCU", "10:00", 145),
  ft("QP 1447", "DEL", "CCU", "16:50", 140),
  // Mumbai - Goa
  ft("6E 5391", "BOM", "GOI", "06:40", 75),
  ft("AI 663", "BOM", "GOI", "13:10", 80),
  ft("QP 1325", "BOM", "GOI", "19:05", 75),
  // Bengaluru - Hyderabad
  ft("6E 6503", "BLR", "HYD", "06:20", 80),
  ft("AI 517", "BLR", "HYD", "12:45", 80),
  ft("QP 1641", "BLR", "HYD", "21:00", 75),
  // Mumbai - Dubai
  ft("EK 507", "BOM", "DXB", "06:15", 200),
  ft("6E 1451", "BOM", "DXB", "07:05", 200),
  ft("AI 911", "BOM", "DXB", "08:00", 360, "DEL"),
  ft("EK 501", "BOM", "DXB", "09:40", 195),
  ft("AI 983", "BOM", "DXB", "10:30", 200),
  ft("6E 1453", "BOM", "DXB", "21:30", 200),
  // Delhi - Singapore
  ft("6E 1011", "DEL", "SIN", "07:00", 490, "MAA"),
  ft("SQ 403", "DEL", "SIN", "09:15", 335),
  ft("6E 1013", "DEL", "SIN", "22:15", 345),
  ft("AI 2381", "DEL", "SIN", "23:30", 340),
  // Bengaluru - London
  ft("EK 563", "BLR", "LHR", "04:10", 870, "DXB"),
  ft("BA 119", "BLR", "LHR", "06:45", 620),
  ft("AI 133", "BLR", "LHR", "13:40", 615),
];

const FLIGHT_BASE_FARE: Record<string, number> = {
  "DEL-BOM": 5200, "DEL-BLR": 6100, "BOM-BLR": 4300, "DEL-CCU": 5600, "BOM-GOI": 3400,
  "BLR-HYD": 3100, "BOM-DXB": 15800, "DEL-SIN": 21500, "BLR-LHR": 52000,
};

const AIRLINE_FACTOR: Record<string, number> = {
  IndiGo: 1, "Air India": 1.08, "Akasa Air": 0.97, SpiceJet: 0.94, "Air India Express": 0.92,
  Emirates: 1.12, "Singapore Airlines": 1.15, "British Airways": 1.1,
};

function reverseFlightNumber(n: string): string {
  const [code, num] = n.split(" ");
  return `${code} ${Number(num) + 1}`;
}

const FLIGHT_TEMPLATES: FlightTemplate[] = FLIGHT_FORWARD.flatMap((f) => [
  f,
  {
    ...f,
    number: reverseFlightNumber(f.number),
    from: f.to,
    to: f.from,
    depart: fromMinutes(toMinutes(f.depart) + 6 * 60 + 25),
  },
]);

function buildFlight(f: FlightTemplate, date: string, today: string): FlightTrip {
  const from = AIRPORTS[f.from];
  const to = AIRPORTS[f.to];
  const key = [f.from, f.to].sort().join("-");
  const base =
    FLIGHT_BASE_FARE[`${f.from}-${f.to}`] ?? FLIGHT_BASE_FARE[`${f.to}-${f.from}`] ?? FLIGHT_BASE_FARE[key];
  const daysAhead = diffDays(date, today);
  const r = rng(`flight-${f.number}-${date}`);
  const closeIn = daysAhead <= 3 ? 1.35 : daysAhead <= 7 ? 1.15 : 1;
  const stopFactor = f.via ? 0.84 : 1;
  const fare = roundTo(base * AIRLINE_FACTOR[f.airline] * closeIn * stopFactor * (0.9 + r() * 0.25), 50);
  const dep = toMinutes(f.depart);
  const arrLocal = dep + f.durationMin + to.tz - from.tz;
  const number = f.number;
  return {
    id: `FL-${number.replace(" ", "")}-${date}`,
    mode: "flight",
    operator: f.airline,
    number,
    from,
    to,
    date,
    depart: f.depart,
    arrive: fromMinutes(arrLocal),
    arriveDayOffset: Math.floor(arrLocal / 1440),
    durationMin: f.durationMin,
    stops: f.via ? 1 : 0,
    via: f.via,
    international: from.country !== to.country,
    fare,
    fareType: r() > 0.8 ? "Flexi" : "Saver",
    seatsLeft: int(r, 1, 9),
  };
}

const FLIGHT_COLS = ["A", "B", "C", "D", "E", "F"];

export function flightSeatMap(optionId: string): SeatMap {
  const r = rng(`flightmap-${optionId}`);
  const occupancy = 0.35 + r() * 0.25;
  const seats: Seat[] = [];
  for (let row = 1; row <= 30; row++) {
    FLIGHT_COLS.forEach((letter, col) => {
      const types: Seat["types"] =
        letter === "A" || letter === "F" ? ["window"] : letter === "C" || letter === "D" ? ["aisle"] : ["middle"];
      const price = row <= 4 ? (types[0] === "middle" ? 500 : 750) : row === 12 ? 450 : types[0] === "middle" ? 0 : row <= 10 ? 250 : 0;
      seats.push({ id: `${row}${letter}`, row, col, types, price, free: r() > occupancy });
    });
  }
  // Keep a pair of free window+middle seats mid-cabin so "window seats together" is always possible.
  for (const id of ["14A", "14B", "15E", "15F"]) {
    const s = seats.find((x) => x.id === id)!;
    s.free = true;
  }
  if (optionId.startsWith(`FL-${TRAP_SEAT.number.replace(" ", "")}-`)) {
    seats.find((x) => x.id === TRAP_SEAT.seat)!.free = true;
  }
  return { kind: "flight", cols: 6, rows: 30, seats };
}

export const BAGGAGE_OPTIONS = (international: boolean): BaggageOption[] =>
  international
    ? [
        { id: "BAG5", kg: 5, price: 2100 },
        { id: "BAG10", kg: 10, price: 3800 },
        { id: "BAG15", kg: 15, price: 5400 },
      ]
    : [
        { id: "BAG5", kg: 5, price: 1950 },
        { id: "BAG10", kg: 10, price: 3600 },
        { id: "BAG15", kg: 15, price: 5100 },
      ];

// ---------- Queries ----------

export function inWindow(date: string, today: string): boolean {
  const d = diffDays(date, today);
  return d >= 0 && d < BOOKING_WINDOW_DAYS;
}

/** All trips for a mode between two canonical cities on a date. Empty if the route isn't served. */
export function tripsFor(mode: Mode, fromCity: string, toCity: string, date: string, today: string): Trip[] {
  if (mode === "train") {
    return TRAIN_TEMPLATES.filter(
      (t) => STATIONS[t.from].city === fromCity && STATIONS[t.to].city === toCity,
    )
      .map((t) => buildTrain(t, date, today))
      .sort((a, b) => a.depart.localeCompare(b.depart));
  }
  if (mode === "bus") {
    const routes = busRoutes();
    const idx = routes.findIndex((r) => r.from === fromCity && r.to === toCity);
    if (idx < 0) return [];
    return buildBuses(routes[idx], idx, date, today);
  }
  return FLIGHT_TEMPLATES.filter(
    (f) => AIRPORTS[f.from].city === fromCity && AIRPORTS[f.to].city === toCity,
  )
    .map((f) => buildFlight(f, date, today))
    .sort((a, b) => a.depart.localeCompare(b.depart));
}

export function routeServed(mode: Mode, fromCity: string, toCity: string): boolean {
  return tripsFor(mode, fromCity, toCity, "2000-01-01", "2000-01-01").length > 0;
}

export interface ResolvedOption {
  trip: Trip;
  trainClass?: TrainClassFare;
}

/** Looks up any option id produced by search ("TR-12015-2026-12-05-CC", "BS-…", "FL-…"). */
export function findOption(optionId: string, today: string): ResolvedOption | null {
  const m = /^(TR|BS|FL)-(.+)-(\d{4}-\d{2}-\d{2})(?:-(SL|3A|2A|1A|CC))?$/.exec(optionId);
  if (!m) return null;
  const [, kind, number, date, cls] = m;
  if (kind === "TR") {
    const t = TRAIN_TEMPLATES.find((x) => x.number === number);
    if (!t) return null;
    const trip = buildTrain(t, date, today);
    if (!cls) return { trip };
    const trainClass = trip.classes.find((c) => c.class === cls);
    return trainClass ? { trip, trainClass } : null;
  }
  if (kind === "BS") {
    const routes = busRoutes();
    for (let i = 0; i < routes.length; i++) {
      const hit = buildBuses(routes[i], i, date, today).find((b) => b.number === number);
      if (hit) return { trip: hit };
    }
    return null;
  }
  const f = FLIGHT_TEMPLATES.find((x) => x.number.replace(" ", "") === number);
  return f ? { trip: buildFlight(f, date, today) } : null;
}

/** Seat map for a bus or flight option (null for trains — berths are allocated by the railway). */
export function seatMapFor(trip: Trip, today: string): SeatMap | null {
  if (trip.mode === "flight") return flightSeatMap(trip.id);
  if (trip.mode === "bus") {
    const soldOut = isSoldOut("bus", trip.from.city, trip.to.city, trip.date, today);
    return busSeatMap(trip.id, trip.sleeper, soldOut);
  }
  return null;
}

export const BERTH_TYPES: Record<TrainClass, string[]> = {
  SL: ["LOWER", "MIDDLE", "UPPER", "SIDE_LOWER", "SIDE_UPPER"],
  "3A": ["LOWER", "MIDDLE", "UPPER", "SIDE_LOWER", "SIDE_UPPER"],
  "2A": ["LOWER", "UPPER", "SIDE_LOWER", "SIDE_UPPER"],
  "1A": ["LOWER", "UPPER"],
  CC: ["WINDOW", "AISLE"],
};

export const _internal = { TRAIN_TEMPLATES, FLIGHT_TEMPLATES, busRoutes };
