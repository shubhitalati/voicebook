// Saved travellers, their (mock) passports and the user's upcoming bookings.
// Passport numbers are fake and stay in this module and the on-screen form;
// no tool ever returns them to the agent.

import type { Booking, Passport, Traveller } from "../types";
import { addDays, addMonths } from "../util";
import { tripsFor } from "./inventory";

export const USER = { id: "T1", name: "Shubhi", homeCity: "Delhi" };

export const TRAVELLERS: Traveller[] = [
  { id: "T1", name: "Shubhi Talati", relation: "self", age: 27, gender: "F", nationality: "IN" },
  { id: "T2", name: "Arjun Talati", relation: "husband", age: 29, gender: "M", nationality: "IN" },
  { id: "T3", name: "Meena Talati", relation: "mother", age: 56, gender: "F", nationality: "IN" },
  { id: "T4", name: "Rakesh Talati", relation: "father", age: 60, gender: "M", nationality: "IN" },
];

/** Initial passport vault, relative to today: T3 expires in 3 months, T4 has none. */
export function initialPassports(today: string): Record<string, Passport> {
  return {
    T1: { number: "Z1234567", expiry: addMonths(today, 62), nationality: "IN" },
    T2: { number: "Z7654321", expiry: addMonths(today, 41), nationality: "IN" },
    T3: { number: "Y2468013", expiry: addMonths(today, 3), nationality: "IN" },
  };
}

/** Two upcoming flights: Mumbai-Dubai tomorrow (check-in open) and Delhi-Bengaluru in 10 days (not open). */
export function initialBookings(today: string): Booking[] {
  const out: Booking[] = [];
  const dxb = tripsFor("flight", "Mumbai", "Dubai", addDays(today, 1), today).find(
    (t) => t.number === "6E 1451",
  );
  const blr = tripsFor("flight", "Delhi", "Bengaluru", addDays(today, 10), today).find(
    (t) => t.number === "6E 2131",
  );
  if (dxb && dxb.mode === "flight") {
    out.push({
      id: "BK1001",
      pnr: "X7K2QD",
      mode: "flight",
      option_id: dxb.id,
      operator: dxb.operator,
      number: dxb.number,
      from: dxb.from,
      to: dxb.to,
      date: dxb.date,
      depart: dxb.depart,
      arrive: dxb.arrive,
      international: true,
      travellers: [
        { traveller_id: "T1", name: "Shubhi Talati" },
        { traveller_id: "T2", name: "Arjun Talati" },
      ],
      total: dxb.fare * 2,
      status: "CONFIRMED",
      bookedAt: addDays(today, -14),
    });
  }
  if (blr && blr.mode === "flight") {
    out.push({
      id: "BK1002",
      pnr: "M3P9LA",
      mode: "flight",
      option_id: blr.id,
      operator: blr.operator,
      number: blr.number,
      from: blr.from,
      to: blr.to,
      date: blr.date,
      depart: blr.depart,
      arrive: blr.arrive,
      international: false,
      travellers: [{ traveller_id: "T1", name: "Shubhi Talati", seat: "8C" }],
      total: blr.fare,
      status: "CONFIRMED",
      bookedAt: addDays(today, -3),
    });
  }
  return out;
}
