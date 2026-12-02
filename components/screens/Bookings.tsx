"use client";

import { useState } from "react";
import type { Booking } from "@/lib/types";
import { checkInStatus } from "@/lib/tools";
import { shortDate, spokenDate } from "@/lib/util";
import { go, ui, useSession } from "../session";
import { Confetti } from "../Confetti";
import { Badge, Button, Card, Footer, Icon, MODE_LABEL, TopBar, cx } from "../ui";

export function Bookings() {
  const s = useSession();
  const upcoming = s.bookings.filter((b) => b.date >= s.today).sort((a, b) => a.date.localeCompare(b.date));
  return (
    <div className="flex min-h-full flex-col">
      <TopBar title="My trips" sub="Upcoming bookings and check-in" back="home" />
      <div className="space-y-3 p-4">
        {upcoming.length === 0 && <Card>No upcoming trips.</Card>}
        {upcoming.map((b) => (
          <BookingCard key={b.id} b={b} />
        ))}
      </div>
    </div>
  );
}

function BookingCard({ b }: { b: Booking }) {
  const s = useSession();
  const ci = checkInStatus(s, b);
  const pending = b.travellers.filter((t) => !t.checked_in).map((t) => t.traveller_id);
  const [picked, setPicked] = useState<string[]>(pending);
  const [open, setOpen] = useState(false);

  return (
    <Card>
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-sky">
            <Icon name={b.mode} className="h-4 w-4" /> {MODE_LABEL[b.mode]} · {b.pnr}
          </div>
          <div className="mt-1 font-semibold">
            {b.from.city} → {b.to.city}
          </div>
          <div className="text-xs text-ink-3">
            {b.operator} {b.number} · {shortDate(b.date)} · {b.depart}
          </div>
        </div>
        <Badge tone={b.status === "CONFIRMED" ? "good" : "warn"}>{b.status}</Badge>
      </div>
      <div className="mt-2 text-xs text-ink-2">
        {b.travellers.map((t) => `${t.name.split(" ")[0]}${t.seat ? ` ${t.seat}` : ""}${t.checked_in ? " ✓" : ""}`).join(" · ")}
      </div>

      {b.mode === "flight" && (
        <div className="mt-3 border-t border-line pt-3">
          {ci.status === "OPEN" && !open && (
            <Button className="h-10 w-full" onClick={() => setOpen(true)}>
              Web check-in
            </Button>
          )}
          {ci.status === "OPEN" && open && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-ink-2">Who is checking in?</div>
              {b.travellers
                .filter((t) => !t.checked_in)
                .map((t) => (
                  <label key={t.traveller_id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-sky"
                      checked={picked.includes(t.traveller_id)}
                      onChange={() =>
                        setPicked((p) => (p.includes(t.traveller_id) ? p.filter((x) => x !== t.traveller_id) : [...p, t.traveller_id]))
                      }
                    />
                    {t.name}
                  </label>
                ))}
              <Button
                className="h-10 w-full"
                disabled={picked.length === 0}
                onClick={() => ui("show_booking_summary", { booking_id: b.id, traveller_ids: picked })}
              >
                Review check-in
              </Button>
            </div>
          )}
          {ci.status === "NOT_OPEN" && (
            <div className="text-xs text-ink-2">
              Check-in opens <span className="font-semibold">{ci.opens_at}</span>
            </div>
          )}
          {ci.status === "CHECKED_IN" && (
            <Button variant="outline" className="h-10 w-full" onClick={() => go("boarding-pass")} disabled={!s.boardingPasses?.some((p) => p.booking_id === b.id)}>
              Checked in · boarding pass
            </Button>
          )}
          {ci.status === "CLOSED" && <div className="text-xs text-ink-3">Check-in closed</div>}
        </div>
      )}
    </Card>
  );
}

export function CheckIn() {
  const s = useSession();
  const c = s.checkInSummary?.data;
  if (!c) return null;
  const b = s.bookings.find((x) => x.id === c.booking_id);
  return (
    <div className="flex min-h-full flex-col">
      <TopBar title="Confirm check-in" sub="Read back before checking in" back="bookings" />
      <div className="space-y-3 p-4">
        <Card>
          <div className="text-lg font-bold">{c.flight}</div>
          <div className="text-sm text-ink-2">{c.route}</div>
          <div className="text-sm">
            {c.date} · {c.depart}
          </div>
          <div className="mt-3 space-y-1.5 border-t border-dashed border-line pt-3">
            {c.travellers.map((t) => (
              <div key={t.traveller_id} className="flex justify-between text-sm">
                <span className="font-medium">{t.name}</span>
                <span className="text-xs text-ink-2">{t.seat ? `Seat ${t.seat}` : "Free seat assigned"}</span>
              </div>
            ))}
          </div>
        </Card>
        {b?.international && (
          <p className="px-1 text-xs text-ink-2">Passports on file will be used. Please check the visa rules for {b.to.city} before you travel.</p>
        )}
      </div>
      <Footer>
        <Button className="w-full" onClick={() => ui("web_check_in", { booking_id: c.booking_id, traveller_ids: c.traveller_ids, confirmation_phrase: "confirm (tapped Check in)" })}>
          Check in {c.travellers.length} traveller{c.travellers.length > 1 ? "s" : ""}
        </Button>
      </Footer>
    </div>
  );
}

export function BoardingPasses() {
  const s = useSession();
  const passes = s.boardingPasses ?? [];
  return (
    <div className="relative flex min-h-full flex-col">
      <Confetti pieces={70} duration={2000} />
      <TopBar title="Boarding passes" sub="Show at security and the gate" back="bookings" />
      <div className="space-y-4 p-4">
        {passes.map((p) => (
          <div key={p.traveller_id} className="overflow-hidden rounded-2xl bg-white shadow">
            <div className="flex items-center justify-between bg-navy px-4 py-3 text-white">
              <span className="font-semibold">{p.flight}</span>
              <span className="text-xs text-white/70">{spokenDate(p.date)}</span>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center px-4 pt-4">
              <div className="text-3xl font-bold">{p.from}</div>
              <Icon name="flight" className="h-5 w-5 rotate-90 text-sky" />
              <div className="text-right text-3xl font-bold">{p.to}</div>
            </div>
            <div className="px-4 pb-1 pt-2 text-sm font-semibold">{p.name}</div>
            <div className="grid grid-cols-4 gap-2 px-4 pb-4 pt-2 text-center">
              {[
                ["Gate", p.gate],
                ["Boarding", p.boarding],
                ["Seat", p.seat],
                ["Seq", String(p.sequence)],
              ].map(([k, v]) => (
                <div key={k}>
                  <div className="text-[10px] uppercase text-ink-3">{k}</div>
                  <div className="font-bold">{v}</div>
                </div>
              ))}
            </div>
            <div className="border-t border-dashed border-line p-4">
              <FakeCode seed={p.booking_id + p.traveller_id} />
            </div>
          </div>
        ))}
      </div>
      <Footer>
        <Button className="w-full" onClick={() => go("home")}>
          Done
        </Button>
      </Footer>
    </div>
  );
}

/** Decorative barcode, not a real boarding pass code. */
function FakeCode({ seed }: { seed: string }) {
  const bars = Array.from(seed + seed + seed).map((ch, i) => (ch.charCodeAt(0) + i) % 4);
  return (
    <div className="flex h-12 items-stretch justify-center gap-[2px]">
      {bars.map((w, i) => (
        <div key={i} className={cx("bg-ink", w === 0 ? "w-[1px]" : w === 1 ? "w-[2px]" : w === 2 ? "w-[3px]" : "w-[1px] opacity-0")} />
      ))}
    </div>
  );
}
