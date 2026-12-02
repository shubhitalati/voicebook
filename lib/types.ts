// Shared domain types for VoiceBook. All inventory is mock data.

export type Mode = "train" | "bus" | "flight";
export type TrainClass = "SL" | "3A" | "2A" | "1A" | "CC";
export const TRAIN_CLASSES: TrainClass[] = ["SL", "3A", "2A", "1A", "CC"];

export type Availability =
  | { kind: "AVAILABLE"; n: number }
  | { kind: "RAC"; n: number }
  | { kind: "WL"; n: number }
  | { kind: "SOLD_OUT" };

export interface Place {
  city: string; // canonical city name, e.g. "Mumbai"
  code: string; // station or airport code shown on cards
  name: string; // station / airport name
}

export interface TrainClassFare {
  option_id: string;
  class: TrainClass;
  fare: number; // per passenger, INR
  availability: Availability;
}

interface TripBase {
  id: string; // base trip id (train: train-level, bus/flight: option id)
  mode: Mode;
  operator: string; // railway / bus operator / airline
  number: string; // train no. / bus service no. / flight no.
  name?: string; // train name
  from: Place;
  to: Place;
  date: string; // YYYY-MM-DD departure date
  depart: string; // HH:MM
  arrive: string; // HH:MM
  arriveDayOffset: number; // 0 same day, 1 next day
  durationMin: number;
}

export interface TrainTrip extends TripBase {
  mode: "train";
  name: string;
  classes: TrainClassFare[];
}

export interface BoardingPoint {
  id: string;
  name: string;
  time: string; // HH:MM
}

export interface BusTrip extends TripBase {
  mode: "bus";
  ac: boolean;
  sleeper: boolean;
  rating: number; // 1..5
  fare: number;
  seatsLeft: number;
  boardingPoints: BoardingPoint[];
  droppingPoints: BoardingPoint[];
}

export interface FlightTrip extends TripBase {
  mode: "flight";
  stops: 0 | 1;
  via?: string;
  international: boolean;
  fare: number;
  fareType: "Saver" | "Flexi";
  seatsLeft: number;
}

export type Trip = TrainTrip | BusTrip | FlightTrip;

// ---- Seats ----

export type SeatType =
  | "window"
  | "aisle"
  | "middle"
  | "lower"
  | "upper"
  | "single";

export interface Seat {
  id: string; // e.g. "14A", "L3", "U12", "22"
  row: number;
  col: number;
  deck?: "lower" | "upper";
  types: SeatType[];
  price: number; // 0 = free
  free: boolean;
}

export interface SeatMap {
  kind: "flight" | "bus-sleeper" | "bus-seater";
  cols: number;
  rows: number;
  seats: Seat[];
}

export type BerthPreference =
  | "LOWER"
  | "MIDDLE"
  | "UPPER"
  | "SIDE_LOWER"
  | "SIDE_UPPER"
  | "WINDOW"
  | "AISLE"
  | "NO_PREFERENCE";

export interface BaggageOption {
  id: string; // "BAG5" | "BAG10" | "BAG15"
  kg: number;
  price: number; // per traveller
}

// ---- Travellers ----

export type Gender = "F" | "M";

export interface Traveller {
  id: string;
  name: string;
  relation: "self" | "husband" | "mother" | "father";
  age: number;
  gender: Gender;
  nationality: string;
}

/** Passport record. Lives only in the app; the number is never returned to the agent. */
export interface Passport {
  number: string;
  expiry: string; // YYYY-MM-DD
  nationality: string;
}

// ---- Bookings ----

export type CheckInStatus = "OPEN" | "NOT_OPEN" | "CLOSED" | "CHECKED_IN";

export interface BookingTraveller {
  traveller_id: string;
  name: string;
  seat?: string;
  berth?: string;
  baggage_kg?: number;
  checked_in?: boolean;
}

export interface Booking {
  id: string;
  pnr: string;
  mode: Mode;
  option_id: string;
  operator: string;
  number: string;
  from: Place;
  to: Place;
  date: string;
  depart: string;
  arrive: string;
  international: boolean;
  travellers: BookingTraveller[];
  total: number;
  status: string; // e.g. "CONFIRMED", "RAC 4", "WL 12"
  boardingPoint?: string;
  bookedAt: string;
}

export interface BoardingPass {
  booking_id: string;
  traveller_id: string;
  name: string;
  flight: string;
  from: string;
  to: string;
  date: string;
  depart: string;
  boarding: string;
  gate: string;
  seat: string;
  sequence: number;
}
