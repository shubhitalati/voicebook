"use client";

import type { SearchFilters } from "@/lib/session";
import type { Trip } from "@/lib/types";
import { availabilityText, busTypeText } from "@/lib/tools";
import { formatDuration, inr, shortDate } from "@/lib/util";
import { ui, useSession } from "../session";
import { Badge, Button, Card, Chip, Icon, MODE_LABEL, TopBar, availabilityLabel, availabilityTone, cx } from "../ui";

type ChipDef = { label: string; on: (f: SearchFilters) => boolean; toggle: (f: SearchFilters) => SearchFilters };

const timeChip = (label: string, w: SearchFilters["time_window"]): ChipDef => ({
  label,
  on: (f) => f.time_window === w,
  toggle: (f) => ({ ...f, time_window: f.time_window === w ? undefined : w }),
});

const CHIPS: Record<Trip["mode"], ChipDef[]> = {
  flight: [
    { label: "Non-stop", on: (f) => f.stops === 0, toggle: (f) => ({ ...f, stops: f.stops === 0 ? undefined : 0 }) },
    timeChip("Morning", "morning"),
    timeChip("Evening", "evening"),
    { label: "Cheapest first", on: (f) => f.sort === "price", toggle: (f) => ({ ...f, sort: f.sort === "price" ? undefined : "price" }) },
  ],
  bus: [
    { label: "AC", on: (f) => /^ac/.test(f.bus_type ?? ""), toggle: (f) => ({ ...f, bus_type: /^ac/.test(f.bus_type ?? "") ? undefined : "ac" }) },
    { label: "Sleeper", on: (f) => (f.bus_type ?? "").includes("sleeper"), toggle: (f) => ({ ...f, bus_type: (f.bus_type ?? "").includes("sleeper") ? undefined : "sleeper" }) },
    { label: "After 9 pm", on: (f) => f.depart_after === "21:00", toggle: (f) => ({ ...f, depart_after: f.depart_after ? undefined : "21:00" }) },
    { label: "Top rated", on: (f) => f.sort === "rating", toggle: (f) => ({ ...f, sort: f.sort === "rating" ? undefined : "rating" }) },
  ],
  train: [
    ...(["SL", "3A", "2A", "CC"] as const).map(
      (c): ChipDef => ({ label: c, on: (f) => f.class === c, toggle: (f) => ({ ...f, class: f.class === c ? undefined : c }) }),
    ),
    timeChip("Morning", "morning"),
    timeChip("Night", "night"),
  ],
};

export default function Results() {
  const s = useSession();
  if (!s.search) return null;
  const { params, from, to, trips, soldOut, totalMatches } = s.search;

  const heard = heardChips(params.mode, from, to, params.date, params.passengers, params.filters);
  const badges = pickBadges(trips);

  const research = (filters: SearchFilters) =>
    ui("search_trips", { mode: params.mode, origin: from, destination: to, date: params.date, passengers: params.passengers, filters });

  return (
    <div className="flex min-h-full flex-col">
      <TopBar title={`${from} → ${to}`} sub={`${params.mode === "bus" ? "Buses" : `${MODE_LABEL[params.mode]}s`} · fares per person`} back="home" />
      <div className="shrink-0 bg-navy px-4 pb-3">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-white/60">We heard</div>
        <div className="flex flex-wrap gap-1.5">
          {heard.map((h) => (
            <span key={h} className="rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-medium text-white ring-1 ring-white/15">
              {h}
            </span>
          ))}
        </div>
      </div>
      <div className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto border-b border-line bg-white px-4 py-2.5">
        {CHIPS[params.mode].map((c) => (
          <Chip key={c.label} active={c.on(params.filters)} onClick={() => research(c.toggle(params.filters))}>
            {c.label}
          </Chip>
        ))}
      </div>

      <div className="space-y-3 p-4">
        {soldOut && (
          <Card className="border-bad/20 bg-bad-50">
            <div className="font-semibold text-bad">Sold out on {shortDate(params.date)}</div>
            <div className="text-sm text-ink-2">Nothing has {params.passengers} seats left. Try another date.</div>
          </Card>
        )}
        {!soldOut && trips.length === 0 && (
          <Card>
            <div className="font-semibold">No matches</div>
            <div className="mb-3 text-sm text-ink-2">Try relaxing the filters.</div>
            <Button variant="outline" onClick={() => research({})}>
              Clear filters
            </Button>
          </Card>
        )}
        {trips.length > 0 && (
          <div className="px-1 text-xs text-ink-3">
            {trips.length === totalMatches ? `${trips.length} options` : `Showing ${trips.length} of ${totalMatches}`}
          </div>
        )}
        {trips.map((t) => (
          <TripCard key={t.id} trip={t} badges={badges[t.id] ?? []} />
        ))}
      </div>
    </div>
  );
}

function Times({ trip }: { trip: Trip }) {
  return (
    <div className="flex items-center gap-3">
      <div>
        <div className="text-[19px] font-bold leading-tight">{trip.depart}</div>
        <div className="text-[11px] text-ink-3">{trip.from.code}</div>
      </div>
      <div className="flex flex-1 flex-col items-center">
        <div className="text-[11px] text-ink-3">{formatDuration(trip.durationMin)}</div>
        <div className="relative my-1 h-px w-full bg-line">
          <span className="absolute -left-0.5 -top-[3px] h-[7px] w-[7px] rounded-full border border-ink-3 bg-white" />
          <span className="absolute -right-0.5 -top-[3px] h-[7px] w-[7px] rounded-full bg-ink-3" />
        </div>
        <div className="text-[11px] text-ink-3">
          {trip.mode === "flight" ? (trip.stops === 0 ? "Non-stop" : `1 stop · ${trip.via}`) : " "}
        </div>
      </div>
      <div className="text-right">
        <div className="text-[19px] font-bold leading-tight">
          {trip.arrive}
          {trip.arriveDayOffset > 0 && <sup className="ml-0.5 text-[10px] text-bad">+{trip.arriveDayOffset}</sup>}
        </div>
        <div className="text-[11px] text-ink-3">{trip.to.code}</div>
      </div>
    </div>
  );
}

function TripCard({ trip, badges }: { trip: Trip; badges: string[] }) {
  const tags = badges.length > 0 && (
    <span className="flex gap-1">
      {badges.map((b) => (
        <Badge key={b} tone="info">
          {b}
        </Badge>
      ))}
    </span>
  );
  if (trip.mode === "train") {
    return (
      <Card className={cx(badges.length > 0 && "border-sky-100")}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Icon name="train" className="h-4 w-4 shrink-0 text-sky" />
            <div className="truncate font-semibold">{trip.name}</div>
            <div className="text-xs text-ink-3">{trip.number}</div>
          </div>
          {tags}
        </div>
        <Times trip={trip} />
        <div className="mt-1 text-[11px] text-ink-3">
          {trip.from.name} → {trip.to.name}
        </div>
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1">
          {trip.classes.map((c) => {
            const a = availabilityText(c.availability);
            return (
              <button
                key={c.class}
                onClick={() => ui("select_option", { option_id: c.option_id })}
                className="min-w-[118px] rounded-xl border border-line p-2 text-left transition hover:border-sky hover:bg-sky-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold">{c.class}</span>
                  <span className="text-[13px] font-bold">{inr(c.fare)}</span>
                </div>
                <div className="mt-1">
                  <Badge tone={availabilityTone(a)}>{availabilityLabel(a)}</Badge>
                </div>
              </button>
            );
          })}
        </div>
      </Card>
    );
  }

  const isBus = trip.mode === "bus";
  return (
    <Card onClick={() => ui("select_option", { option_id: trip.id })} className={cx(badges.length > 0 && "border-sky-100")}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Icon name={trip.mode} className="h-4 w-4 text-sky" />
            <span className="font-semibold">{trip.operator}</span>
            {tags}
          </div>
          <div className="mt-0.5 text-xs text-ink-3">
            {isBus ? busTypeText(trip) : `${trip.number} · ${trip.fareType}`}
          </div>
        </div>
        <div className="text-right">
          <div className="text-lg font-bold">{inr(trip.fare)}</div>
          {trip.seatsLeft <= 5 && <Badge tone="warn">Only {trip.seatsLeft} left</Badge>}
        </div>
      </div>
      <Times trip={trip} />
      {isBus && (
        <div className="mt-2 flex items-center gap-2 text-xs text-ink-2">
          <Badge tone="good">★ {trip.rating}</Badge>
          <span>
            {trip.seatsLeft} seats · boards {trip.boardingPoints[0].name}
          </span>
        </div>
      )}
    </Card>
  );
}

/** What the search actually used, so the user can see what VoiceBook understood. */
function heardChips(mode: Trip["mode"], from: string, to: string, date: string, pax: number, f: SearchFilters): string[] {
  const chips = [MODE_LABEL[mode], `${from} → ${to}`, shortDate(date), `${pax} traveller${pax > 1 ? "s" : ""}`];
  if (f.class) chips.push(f.class);
  if (f.bus_type) chips.push(f.bus_type.replace(/_/g, " ").replace(/\bac\b/i, "AC").replace(/^non ac/i, "Non-AC"));
  if (f.stops === 0) chips.push("Non-stop");
  if (f.time_window) chips.push(f.time_window[0].toUpperCase() + f.time_window.slice(1));
  if (f.depart_after) chips.push(`After ${f.depart_after}`);
  if (f.depart_before) chips.push(`Before ${f.depart_before}`);
  if (f.airline) chips.push(f.airline);
  if (f.max_price) chips.push(`Under ${inr(f.max_price)}`);
  return chips;
}

/** "Cheapest" and "Fastest" from the real results (only when there is a choice to make). */
function pickBadges(trips: Trip[]): Record<string, string[]> {
  if (trips.length < 2) return {};
  const price = (t: Trip) => (t.mode === "train" ? Math.min(...t.classes.map((c) => c.fare)) : t.fare);
  const cheapest = trips.reduce((a, b) => (price(b) < price(a) ? b : a));
  const fastest = trips.reduce((a, b) => (b.durationMin < a.durationMin ? b : a));
  const out: Record<string, string[]> = {};
  (out[cheapest.id] ??= []).push("Cheapest");
  (out[fastest.id] ??= []).push("Fastest");
  return out;
}
