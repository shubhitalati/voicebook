import type { Mode, Place } from "../types";

// Canonical cities and the spoken / written aliases that map to them.
const CITY_ALIASES: Record<string, string[]> = {
  Delhi: ["delhi", "new delhi", "ndls", "del", "dilli", "nzm", "hazrat nizamuddin", "nizamuddin"],
  Mumbai: ["mumbai", "bombay", "bom", "csmt", "bct", "mumbai central"],
  Pune: ["pune", "poona"],
  Jaipur: ["jaipur", "jp", "jai", "pink city"],
  Lucknow: ["lucknow", "lko"],
  Bengaluru: ["bengaluru", "bangalore", "bengalooru", "blr", "sbc", "ksr bengaluru"],
  Chennai: ["chennai", "madras", "maa", "mas"],
  Ahmedabad: ["ahmedabad", "amdavad", "adi", "amd"],
  Hyderabad: ["hyderabad", "hyd", "secunderabad"],
  Goa: ["goa", "panaji", "panjim", "goi", "madgaon"],
  Manali: ["manali"],
  Kolkata: ["kolkata", "calcutta", "ccu"],
  Kochi: ["kochi", "cochin", "ernakulam", "ernakulam junction", "ers", "cok"],
  Thiruvananthapuram: ["thiruvananthapuram", "trivandrum", "tvc", "tvm", "trv", "thiruvananthapuram central"],
  Indore: ["indore", "indb", "idr", "indore junction"],
  Dubai: ["dubai", "dxb"],
  Singapore: ["singapore", "sin"],
  London: ["london", "lhr", "heathrow"],
};

const ALIAS_INDEX: Record<string, string> = {};
for (const [city, aliases] of Object.entries(CITY_ALIASES)) {
  ALIAS_INDEX[city.toLowerCase()] = city;
  for (const a of aliases) ALIAS_INDEX[a] = city;
}

/** Maps "Bombay", "NDLS", "bangalore" etc. to a canonical city, or null if unknown. */
export function resolveCity(input: string): string | null {
  const key = input.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.,]/g, "");
  if (ALIAS_INDEX[key]) return ALIAS_INDEX[key];
  // tolerate "delhi city", "mumbai airport" etc.
  const first = key.replace(/\b(city|airport|station|junction|jn)\b/g, "").trim();
  return ALIAS_INDEX[first] ?? null;
}

export const STATIONS: Record<string, Place> = {
  NDLS: { city: "Delhi", code: "NDLS", name: "New Delhi" },
  JP: { city: "Jaipur", code: "JP", name: "Jaipur Jn" },
  LKO: { city: "Lucknow", code: "LKO", name: "Lucknow Charbagh" },
  CSMT: { city: "Mumbai", code: "CSMT", name: "Mumbai CSMT" },
  BCT: { city: "Mumbai", code: "BCT", name: "Mumbai Central" },
  PUNE: { city: "Pune", code: "PUNE", name: "Pune Jn" },
  SBC: { city: "Bengaluru", code: "SBC", name: "KSR Bengaluru" },
  MAS: { city: "Chennai", code: "MAS", name: "Chennai Central" },
  ADI: { city: "Ahmedabad", code: "ADI", name: "Ahmedabad Jn" },
  NZM: { city: "Delhi", code: "NZM", name: "Hazrat Nizamuddin" },
  ERS: { city: "Kochi", code: "ERS", name: "Ernakulam Jn" },
  TVC: { city: "Thiruvananthapuram", code: "TVC", name: "Thiruvananthapuram Central" },
  INDB: { city: "Indore", code: "INDB", name: "Indore Jn" },
};

/** Minutes ahead of (+) or behind (-) IST, for showing local arrival times. */
export const AIRPORTS: Record<string, Place & { tz: number; country: string }> = {
  DEL: { city: "Delhi", code: "DEL", name: "Indira Gandhi Intl", tz: 0, country: "IN" },
  BOM: { city: "Mumbai", code: "BOM", name: "Chhatrapati Shivaji Maharaj Intl", tz: 0, country: "IN" },
  BLR: { city: "Bengaluru", code: "BLR", name: "Kempegowda Intl", tz: 0, country: "IN" },
  MAA: { city: "Chennai", code: "MAA", name: "Chennai Intl", tz: 0, country: "IN" },
  CCU: { city: "Kolkata", code: "CCU", name: "Netaji Subhas Chandra Bose Intl", tz: 0, country: "IN" },
  HYD: { city: "Hyderabad", code: "HYD", name: "Rajiv Gandhi Intl", tz: 0, country: "IN" },
  GOI: { city: "Goa", code: "GOI", name: "Goa Dabolim", tz: 0, country: "IN" },
  AMD: { city: "Ahmedabad", code: "AMD", name: "Ahmedabad", tz: 0, country: "IN" },
  LKO: { city: "Lucknow", code: "LKO", name: "Lucknow", tz: 0, country: "IN" },
  DXB: { city: "Dubai", code: "DXB", name: "Dubai Intl", tz: -90, country: "AE" },
  SIN: { city: "Singapore", code: "SIN", name: "Singapore Changi", tz: 150, country: "SG" },
  LHR: { city: "London", code: "LHR", name: "London Heathrow", tz: -330, country: "GB" },
};

export function busPlace(city: string): Place {
  return { city, code: city.slice(0, 3).toUpperCase(), name: city };
}

/** Cities each mode can search, used for "not served" messages. */
export function citiesFor(mode: Mode): string[] {
  const set = new Set<string>();
  const routes =
    mode === "train" ? TRAIN_ROUTE_CITIES : mode === "bus" ? BUS_ROUTE_CITIES : FLIGHT_ROUTE_CITIES;
  for (const [a, b] of routes) {
    set.add(a);
    set.add(b);
  }
  return [...set].sort();
}

export const TRAIN_ROUTE_CITIES: [string, string][] = [
  ["Delhi", "Jaipur"],
  ["Delhi", "Lucknow"],
  ["Mumbai", "Pune"],
  ["Bengaluru", "Chennai"],
  ["Mumbai", "Ahmedabad"],
  ["Delhi", "Kochi"],
  ["Delhi", "Thiruvananthapuram"],
  ["Delhi", "Indore"],
];

export const BUS_ROUTE_CITIES: [string, string][] = [
  ["Bengaluru", "Hyderabad"],
  ["Mumbai", "Goa"],
  ["Delhi", "Manali"],
  ["Pune", "Bengaluru"],
  ["Chennai", "Bengaluru"],
];

export const FLIGHT_ROUTE_CITIES: [string, string][] = [
  ["Delhi", "Mumbai"],
  ["Delhi", "Bengaluru"],
  ["Mumbai", "Bengaluru"],
  ["Delhi", "Kolkata"],
  ["Mumbai", "Goa"],
  ["Bengaluru", "Hyderabad"],
  ["Mumbai", "Dubai"],
  ["Delhi", "Singapore"],
  ["Bengaluru", "London"],
];

export function routeLabel(routes: [string, string][]): string {
  return routes.map(([a, b]) => `${a}-${b}`).join(", ");
}

/**
 * Real places people will ask for that this prototype has no inventory for. Recognising
 * them lets search_trips say "not available yet" instead of "say that again", so the
 * agent doesn't make the user repeat a city it heard perfectly well.
 */
const KNOWN_UNSERVED: string[] = [
  "Agra", "Ajmer", "Amritsar", "Aurangabad", "Ayodhya", "Bhopal", "Bhubaneswar", "Chandigarh",
  "Coimbatore", "Dehradun", "Darjeeling", "Gwalior", "Guwahati", "Haridwar", "Jaisalmer", "Jammu",
  "Jodhpur", "Kanpur", "Kozhikode", "Calicut", "Leh", "Madurai", "Mangaluru", "Mangalore", "Mysuru",
  "Mysore", "Nagpur", "Nashik", "Ooty", "Patna", "Pondicherry", "Puducherry", "Prayagraj", "Allahabad",
  "Puri", "Raipur", "Rajkot", "Ranchi", "Rishikesh", "Shimla", "Srinagar", "Surat", "Thrissur",
  "Tirupati", "Udaipur", "Ujjain", "Vadodara", "Baroda", "Varanasi", "Banaras", "Vijayawada",
  "Visakhapatnam", "Vizag", "Alleppey", "Alappuzha", "Munnar", "Kashmir",
  "Bangkok", "Kathmandu", "Colombo", "Paris", "New York", "Abu Dhabi", "Doha", "Kuala Lumpur",
];
const UNSERVED_INDEX = new Map(KNOWN_UNSERVED.map((c) => [c.toLowerCase(), c]));

/** A real place we recognise but have no inventory for, else null. */
export function knownUnservedPlace(input: string): string | null {
  return UNSERVED_INDEX.get(input.trim().toLowerCase().replace(/\s+/g, " ")) ?? null;
}

/** Cities reachable from `city` by this mode, for "try one of these" messages. */
export function destinationsFrom(mode: Mode, city: string): string[] {
  const routes = mode === "train" ? TRAIN_ROUTE_CITIES : mode === "bus" ? BUS_ROUTE_CITIES : FLIGHT_ROUTE_CITIES;
  return routes.flatMap(([a, b]) => (a === city ? [b] : b === city ? [a] : []));
}

/** States people name instead of a city, mapped to the cities we serve there. */
export const STATE_CITIES: Record<string, string[]> = {
  kerala: ["Kochi", "Thiruvananthapuram"],
  rajasthan: ["Jaipur"],
  maharashtra: ["Mumbai", "Pune"],
  karnataka: ["Bengaluru"],
  "tamil nadu": ["Chennai"],
  gujarat: ["Ahmedabad"],
  "uttar pradesh": ["Lucknow"],
  "madhya pradesh": ["Indore"],
  telangana: ["Hyderabad"],
  "himachal pradesh": ["Manali"],
  "west bengal": ["Kolkata"],
};

/** Canonical cities named anywhere in free text (the name itself, or aliases of 4+ letters so codes like "sin" never match English words). */
export function citiesIn(text: string): string[] {
  const t = ` ${text.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ")} `;
  const found = new Set<string>();
  for (const [city, aliases] of Object.entries(CITY_ALIASES))
    if ([city.toLowerCase(), ...aliases.filter((a) => a.length >= 4)].some((a) => t.includes(` ${a} `))) found.add(city);
  return [...found];
}
