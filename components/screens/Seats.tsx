"use client";

import { useState } from "react";
import type { Seat } from "@/lib/types";
import { BERTH_TYPES } from "@/lib/data/inventory";
import { availabilityText, busTypeText, seatView } from "@/lib/tools";
import { inr, shortDate } from "@/lib/util";
import { go, toast, ui, useSession } from "../session";
import { Badge, Button, Card, Chip, Footer, TopBar, availabilityTone, cx, StepBar } from "../ui";

export default function Seats() {
  const s = useSession();
  const sel = s.selection;
  const pax = s.search?.params.passengers ?? 1;
  const [picked, setPicked] = useState<string[]>(s.seats);
  const [deck, setDeck] = useState<"lower" | "upper">("lower");
  if (!sel) return null;
  const { trip } = sel;
  const next = () => go("travellers");

  const header = (
    <Card>
      <div className="flex items-start justify-between">
        <div>
          <div className="font-semibold">
            {trip.mode === "train" ? `${trip.number} ${trip.name}` : `${trip.operator} ${trip.number}`}
          </div>
          <div className="text-xs text-ink-3">
            {trip.from.city} {trip.depart} → {trip.to.city} {trip.arrive} · {shortDate(trip.date)}
          </div>
          {trip.mode === "bus" && <div className="text-xs text-ink-3">{busTypeText(trip)}</div>}
        </div>
        <div className="text-right">
          <div className="font-bold">{inr(sel.fare)}</div>
          <div className="text-[11px] text-ink-3">per person</div>
        </div>
      </div>
      {sel.trainClass && (
        <div className="mt-2 flex items-center gap-2 text-sm">
          <span className="font-semibold">{sel.trainClass.class}</span>
          <Badge tone={availabilityTone(availabilityText(sel.trainClass.availability))}>
            {availabilityText(sel.trainClass.availability)}
          </Badge>
          {sel.trainClass.availability.kind === "WL" && <span className="text-xs text-bad">May not confirm</span>}
        </div>
      )}
    </Card>
  );

  // ---- Train: berth preference only ----
  if (trip.mode === "train") {
    const cls = sel.trainClass!.class;
    const prefs = [...BERTH_TYPES[cls], "NO_PREFERENCE"];
    return (
      <div className="flex min-h-full flex-col">
        <TopBar title="Berth preference" sub="Final berth is allotted by the railway" back="results" />
        <StepBar mode="train" current="seats" />
        <div className="space-y-3 p-4">
          {header}
          <Card>
            <div className="mb-3 text-sm font-semibold">Preferred {cls === "CC" ? "seat" : "berth"}</div>
            <div className="flex flex-wrap gap-2">
              {prefs.map((p) => (
                <Chip key={p} active={s.berthPreference === p} onClick={() => ui("choose_seats", { option_id: sel.optionId, berth_preference: p })}>
                  {p.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
                </Chip>
              ))}
            </div>
            <CoachSketch cls={cls} highlight={s.berthPreference} />
          </Card>
        </div>
        <Footer>
          <Button className="w-full" onClick={next}>
            Continue to travellers
          </Button>
        </Footer>
      </div>
    );
  }

  // ---- Bus / flight: seat map ----
  const seats = seatView(s);
  const byId = Object.fromEntries(seats.map((x) => [x.id, x]));
  const held = s.seats;
  const extra = picked.reduce((a, id) => a + (byId[id]?.price ?? 0), 0);
  const dirty = picked.join() !== held.join();

  function toggle(seat: Seat) {
    if (!seat.free) return;
    setPicked((p) => {
      if (p.includes(seat.id)) return p.filter((x) => x !== seat.id);
      if (p.length >= pax) {
        toast(`You can pick ${pax} seat${pax > 1 ? "s" : ""}. Tap a picked seat to remove it.`, "info");
        return p;
      }
      return [...p, seat.id];
    });
  }

  function hold() {
    const r = ui("choose_seats", { option_id: sel!.optionId, seats: picked });
    if (!r.ok) setPicked(s.seats);
  }

  const canContinue = trip.mode === "flight" || held.length === pax;

  return (
    <div className="flex min-h-full flex-col">
      <TopBar title="Choose seats" sub={`Pick ${pax} · paid seats show their price`} back="results" />
      <StepBar mode={trip.mode} current="seats" />
      <div className="space-y-3 p-4">
        {header}

        {trip.mode === "bus" && (
          <Card>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <label>
                <div className="mb-1 text-[11px] font-medium uppercase text-ink-3">Boarding</div>
                <select
                  value={sel.boardingPointId}
                  onChange={(e) => ui("select_option", { option_id: sel.optionId, boarding_point_id: e.target.value, dropping_point_id: sel.droppingPointId })}
                  className="w-full rounded-lg border border-line px-2 py-1.5"
                >
                  {trip.boardingPoints.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.time} {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <div className="mb-1 text-[11px] font-medium uppercase text-ink-3">Dropping</div>
                <select
                  value={sel.droppingPointId}
                  onChange={(e) => ui("select_option", { option_id: sel.optionId, boarding_point_id: sel.boardingPointId, dropping_point_id: e.target.value })}
                  className="w-full rounded-lg border border-line px-2 py-1.5"
                >
                  {trip.droppingPoints.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.time} {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-2 text-[11px] text-ink-3">Changing a point clears picked seats.</div>
          </Card>
        )}

        <Card>
          <Legend flight={trip.mode === "flight"} />
          {trip.mode === "bus" && trip.sleeper && (
            <div className="mb-3 flex gap-2">
              <Chip active={deck === "lower"} onClick={() => setDeck("lower")}>
                Lower deck
              </Chip>
              <Chip active={deck === "upper"} onClick={() => setDeck("upper")}>
                Upper deck
              </Chip>
            </div>
          )}
          {trip.mode === "flight" ? (
            <FlightGrid seats={seats} picked={picked} held={held} onTap={toggle} />
          ) : (
            <BusGrid seats={seats.filter((x) => !trip.sleeper || x.deck === deck)} sleeper={trip.sleeper} picked={picked} held={held} onTap={toggle} />
          )}
        </Card>
      </div>
      <Footer>
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="text-ink-2">
            {picked.length ? `Seats ${picked.join(", ")}` : trip.mode === "flight" ? "Seats optional: free ones are assigned at check-in" : "No seats picked"}
          </span>
          {extra > 0 && <span className="font-semibold">+{inr(extra)}</span>}
        </div>
        {dirty ? (
          <Button className="w-full" onClick={hold} disabled={picked.length === 0}>
            Hold {picked.length} seat{picked.length === 1 ? "" : "s"}
          </Button>
        ) : (
          <Button className="w-full" onClick={next} disabled={!canContinue}>
            {canContinue ? "Continue to travellers" : `Pick ${pax} seat${pax > 1 ? "s" : ""} to continue`}
          </Button>
        )}
      </Footer>
    </div>
  );
}

function Legend({ flight }: { flight: boolean }) {
  return (
    <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-2">
      <span className="flex items-center gap-1"><i className="h-3 w-3 rounded border border-line bg-white" /> Free</span>
      {flight && <span className="flex items-center gap-1"><i className="h-3 w-3 rounded border border-warn bg-warn/15" /> Paid</span>}
      <span className="flex items-center gap-1"><i className="h-3 w-3 rounded bg-sky" /> Yours</span>
      <span className="flex items-center gap-1"><i className="h-3 w-3 rounded bg-ink/10" /> Taken</span>
    </div>
  );
}

function seatClass(seat: Seat, picked: string[], held: string[]) {
  if (picked.includes(seat.id)) return "bg-sky text-white border-sky";
  if (held.includes(seat.id)) return "bg-sky/30 border-sky text-ink";
  if (!seat.free) return "bg-ink/10 border-transparent text-transparent cursor-not-allowed";
  if (seat.price > 0) return "bg-warn/15 border-warn text-warn-dark hover:bg-warn/30";
  return "bg-white border-line text-ink-2 hover:border-sky";
}

function FlightGrid({ seats, picked, held, onTap }: { seats: Seat[]; picked: string[]; held: string[]; onTap: (s: Seat) => void }) {
  const rows = Array.from({ length: 30 }, (_, i) => i + 1);
  return (
    <div className="mx-auto w-fit">
      <div className="mb-1 grid grid-cols-[repeat(3,28px)_22px_repeat(3,28px)] gap-1 text-center text-[10px] font-semibold text-ink-3">
        {["A", "B", "C", "", "D", "E", "F"].map((c, i) => <div key={i}>{c}</div>)}
      </div>
      <div className="space-y-1">
        {rows.map((r) => {
          const rowSeats = seats.filter((x) => x.row === r);
          const cell = (i: number) => {
            const seat = rowSeats[i];
            return (
              <button
                key={seat.id}
                title={`${seat.id} ${seat.types.join(" ")}${seat.price ? ` · ${inr(seat.price)}` : ""}`}
                aria-label={`Seat ${seat.id}${seat.free ? "" : " taken"}`}
                onClick={() => onTap(seat)}
                className={cx("h-7 w-7 rounded-md border text-[9px] font-semibold", seatClass(seat, picked, held))}
              >
                {seat.price > 0 && seat.free && !picked.includes(seat.id) ? "₹" : seat.id.replace(/\d+/, "")}
              </button>
            );
          };
          return (
            <div key={r} className={cx("grid grid-cols-[repeat(3,28px)_22px_repeat(3,28px)] gap-1", r === 12 && "mt-2")}>
              {[0, 1, 2].map(cell)}
              <div className="grid place-items-center text-[10px] text-ink-3">{r}</div>
              {[3, 4, 5].map(cell)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BusGrid({ seats, sleeper, picked, held, onTap }: { seats: Seat[]; sleeper: boolean; picked: string[]; held: string[]; onTap: (s: Seat) => void }) {
  if (sleeper) {
    return (
      <div className="mx-auto w-fit rounded-2xl border border-line p-3">
        <div className="space-y-2">
          {Array.from({ length: 5 }, (_, row) => (
            <div key={row} className="grid grid-cols-[44px_28px_44px_44px] gap-2">
              {[0, 1, 2].map((col) => {
                const seat = seats.find((x) => x.row === row && x.col === col)!;
                const btn = (
                  <button
                    key={seat.id}
                    onClick={() => onTap(seat)}
                    aria-label={`Berth ${seat.id}${seat.free ? "" : " taken"}`}
                    className={cx("h-[72px] w-11 rounded-lg border text-[11px] font-semibold", seatClass(seat, picked, held))}
                  >
                    {seat.id}
                  </button>
                );
                return col === 0 ? [btn, <div key={`a${row}`} />] : btn;
              })}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto w-fit rounded-2xl border border-line p-3">
      <div className="space-y-1.5">
        {Array.from({ length: 10 }, (_, row) => (
          <div key={row} className="grid grid-cols-[32px_32px_20px_32px_32px] gap-1.5">
            {[0, 1, 2, 3].map((col) => {
              const seat = seats.find((x) => x.row === row && x.col === col)!;
              const btn = (
                <button
                  key={seat.id}
                  onClick={() => onTap(seat)}
                  aria-label={`Seat ${seat.id}${seat.free ? "" : " taken"}`}
                  className={cx("h-8 w-8 rounded-md border text-[10px] font-semibold", seatClass(seat, picked, held))}
                >
                  {seat.id}
                </button>
              );
              return col === 1 ? [btn, <div key={`a${row}`} />] : btn;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A tiny bay diagram so the berth names mean something. */
function CoachSketch({ cls, highlight }: { cls: string; highlight: string | null }) {
  const cells: { k: string; label: string }[] =
    cls === "CC"
      ? [
          { k: "WINDOW", label: "W" },
          { k: "AISLE", label: "A" },
          { k: "AISLE", label: "A" },
          { k: "WINDOW", label: "W" },
        ]
      : cls === "1A"
        ? [
            { k: "UPPER", label: "Upper" },
            { k: "LOWER", label: "Lower" },
          ]
        : [
            ...(cls === "2A" ? [] : [{ k: "UPPER", label: "Upper" }, { k: "MIDDLE", label: "Middle" }]),
            ...(cls === "2A" ? [{ k: "UPPER", label: "Upper" }] : []),
            { k: "LOWER", label: "Lower" },
            { k: "SIDE_UPPER", label: "Side upper" },
            { k: "SIDE_LOWER", label: "Side lower" },
          ];
  return (
    <div className="mt-4 flex flex-wrap gap-1.5">
      {cells.map((c, i) => (
        <div
          key={i}
          className={cx(
            "rounded-md border px-2 py-1 text-[11px]",
            highlight === c.k ? "border-sky bg-sky text-white" : "border-line text-ink-3",
          )}
        >
          {c.label}
        </div>
      ))}
    </div>
  );
}
