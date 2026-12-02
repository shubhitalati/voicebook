// Writes a snapshot of the mock inventory for the next 30 days to data/inventory.snapshot.json.
// The app generates the same data on the fly (deterministically), so this file is for
// inspecting the data and pinning eval runs, not something the app reads.
//   npm run seed                 -> from today
//   npm run seed -- 2026-12-01   -> from a fixed date (what evals use)

import { mkdirSync, writeFileSync } from "node:fs";
import { BOOKING_WINDOW_DAYS, tripsFor } from "../lib/data/inventory";
import { BUS_ROUTE_CITIES, FLIGHT_ROUTE_CITIES, TRAIN_ROUTE_CITIES } from "../lib/data/places";
import { initialBookings, TRAVELLERS } from "../lib/data/people";
import type { Mode } from "../lib/types";
import { addDays, localToday } from "../lib/util";

const today = process.argv[2] ?? localToday();
const trips: Record<string, unknown> = {};
let count = 0;

const sets: [Mode, [string, string][]][] = [
  ["train", TRAIN_ROUTE_CITIES],
  ["bus", BUS_ROUTE_CITIES],
  ["flight", FLIGHT_ROUTE_CITIES],
];
for (const [mode, routes] of sets) {
  for (const [a, b] of routes) {
    for (const [from, to] of [[a, b], [b, a]]) {
      for (let i = 0; i < BOOKING_WINDOW_DAYS; i++) {
        const date = addDays(today, i);
        const list = tripsFor(mode, from, to, date, today);
        trips[`${mode}:${from}-${to}:${date}`] = list;
        count += list.length;
      }
    }
  }
}

mkdirSync("data", { recursive: true });
writeFileSync(
  "data/inventory.snapshot.json",
  JSON.stringify(
    {
      generated_for: today,
      travellers: TRAVELLERS, // passports are deliberately not exported
      bookings: initialBookings(today),
      trips,
    },
    null,
    1,
  ),
);
console.log(`Wrote ${count} trips over ${BOOKING_WINDOW_DAYS} days from ${today} to data/inventory.snapshot.json`);
