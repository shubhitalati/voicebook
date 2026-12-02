"use client";

import { useState } from "react";
import { completePayment } from "@/lib/tools";
import type { Booking } from "@/lib/types";
import { inr, shortDate } from "@/lib/util";
import { Confetti } from "../Confetti";
import { go, store, toast, useSession } from "../session";
import { Badge, Button, Card, Footer, Icon, TopBar, availabilityLabel, cx } from "../ui";

const METHODS = [
  { id: "upi", label: "UPI", sub: "Pay with any UPI app", icon: "spark" },
  { id: "wallet", label: "Wallet", sub: "Balance Rs 12,450 (demo)", icon: "ticket" },
  { id: "card", label: "Credit / debit card", sub: "Saved Visa •••• 0000 (demo)", icon: "bag" },
];

/** Fake pay screen. Nothing here takes real payment details. */
export function Payment() {
  const s = useSession();
  const [method, setMethod] = useState("upi");
  if (!s.payment) return null;
  const sum = s.payment.summary;
  return (
    <div className="flex min-h-full flex-col">
      <TopBar title="Payment" sub="Prototype: no real money moves" back="summary" />
      <div className="bg-navy px-5 pb-5 pt-1 text-white">
        <div className="text-[12px] text-white/70">Amount to pay</div>
        <div className="text-[30px] font-bold leading-tight">{inr(s.payment.amount)}</div>
        <div className="mt-1 text-[12px] text-white/70">
          {sum.title} · {sum.spoken_date} · {sum.depart}
        </div>
      </div>
      <div className="space-y-2 p-4">
        <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Pay using</div>
        {METHODS.map((m) => (
          <Card key={m.id} selected={method === m.id} onClick={() => setMethod(m.id)} className="p-3.5">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-sky-50 text-navy">
                <Icon name={m.icon} className="h-5 w-5" />
              </span>
              <div className="flex-1">
                <div className="font-semibold">{m.label}</div>
                <div className="text-xs text-ink-3">{m.sub}</div>
              </div>
              <span className={cx("grid h-5 w-5 place-items-center rounded-full border-2", method === m.id ? "border-sky" : "border-line")}>
                {method === m.id && <span className="h-2.5 w-2.5 rounded-full bg-sky" />}
              </span>
            </div>
          </Card>
        ))}
        <p className="flex items-start gap-2 px-1 pt-2 text-[12px] leading-snug text-ink-2">
          <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-good" />
          VoiceBook never takes card, UPI or OTP details by voice. You pay here by tapping.
        </p>
      </div>
      <Footer>
        <Button className="w-full" onClick={() => completePayment(store)}>
          Pay {inr(s.payment.amount)}
        </Button>
      </Footer>
    </div>
  );
}

/** A calendar file (.ics) for the trip, built in the browser. */
function calendarFile(b: Booking): string {
  const start = `${b.date.replace(/-/g, "")}T${b.depart.replace(":", "")}00`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//VoiceBook prototype//EN",
    "BEGIN:VEVENT",
    `UID:${b.id}@voicebook.local`,
    `DTSTART:${start}`,
    `SUMMARY:${b.operator} ${b.number}: ${b.from.city} to ${b.to.city}`,
    `DESCRIPTION:PNR ${b.pnr}. Status ${b.status}. Booked with VoiceBook (prototype).`,
    `LOCATION:${b.from.name}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n");
}

export function Confirmed() {
  const s = useSession();
  const b = s.bookings.find((x) => x.id === s.lastBookingId);
  if (!b) return null;
  const confirmed = b.status === "CONFIRMED";
  const statusLabel = confirmed ? "Confirmed" : availabilityLabel(b.status);

  const addToCalendar = () => {
    const url = URL.createObjectURL(new Blob([calendarFile(b)], { type: "text/calendar" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `voicebook-${b.pnr}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const share = async () => {
    const text = `I'm going to ${b.to.city}! ${b.operator} ${b.number}, ${shortDate(b.date)} ${b.depart}. PNR ${b.pnr}.`;
    try {
      if (navigator.share) await navigator.share({ title: "My VoiceBook trip", text });
      else {
        await navigator.clipboard.writeText(text);
        toast("Trip details copied", "info");
      }
    } catch {
      // share sheet closed
    }
  };

  return (
    <div className="relative flex min-h-full flex-col bg-white">
      <Confetti />
      <div className="flex flex-col items-center px-5 pb-4 pt-12 text-center">
        <div className="vb-pop grid h-16 w-16 place-items-center rounded-full bg-good text-white">
          <Icon name="check" className="h-8 w-8" />
        </div>
        <div className="mt-4 text-[22px] font-bold text-ink">Booking successful</div>
        <div className="mt-1 text-[15px] text-ink-2">You&apos;re going to {b.to.city}!</div>
        <div className="mt-1 text-[12px] text-ink-3">Paid {inr(b.total)} (demo)</div>
      </div>

      <div className="px-4">
        <div className="relative overflow-hidden rounded-2xl border border-line bg-white">
          <div className="bg-sky-50 px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-2">{b.mode === "train" ? "PNR" : "Booking ref"}</span>
              <Badge tone={confirmed ? "good" : "warn"}>{statusLabel}</Badge>
            </div>
            <div className="mt-1 font-mono text-[24px] tracking-wider text-navy">{b.pnr}</div>
          </div>
          <div className="px-4 py-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[18px] font-bold">{b.depart}</div>
                <div className="text-[12px] text-ink-2">{b.from.city}</div>
              </div>
              <span className="flex flex-col items-center text-sky">
                <Icon name={b.mode} className="h-5 w-5" />
              </span>
              <div className="text-right">
                <div className="text-[18px] font-bold">{b.arrive}</div>
                <div className="text-[12px] text-ink-2">{b.to.city}</div>
              </div>
            </div>
            <div className="mt-2 text-[12px] text-ink-2">
              {b.operator} {b.number} · {shortDate(b.date)}
              {b.boardingPoint ? ` · board at ${b.boardingPoint}` : ""}
            </div>
            <div className="mt-1 text-[12px] text-ink-2">{b.travellers.map((t) => t.name.split(" ")[0] + (t.seat ? ` (${t.seat})` : "")).join(", ")}</div>
          </div>
          <div className="relative grid grid-cols-2 border-t border-dashed border-line text-[13px] font-semibold text-sky-dark">
            <span className="absolute -left-2 -top-2 h-4 w-4 rounded-full border border-line bg-white" />
            <span className="absolute -right-2 -top-2 h-4 w-4 rounded-full border border-line bg-white" />
            <button onClick={addToCalendar} className="flex items-center justify-center gap-1.5 py-3 hover:bg-sky-50">
              <Icon name="calendar" className="h-4 w-4" /> Add to calendar
            </button>
            <button onClick={() => void share()} className="flex items-center justify-center gap-1.5 border-l border-line py-3 hover:bg-sky-50">
              <Icon name="share" className="h-4 w-4" /> Share
            </button>
          </div>
        </div>

        {!confirmed && (
          <p className="mt-3 rounded-xl bg-warn-50 px-3 py-2 text-[12px] text-warn-dark">
            This ticket is {b.status}, so it may not confirm. Check its status before you travel.
          </p>
        )}
        {b.mode === "flight" && <p className="mt-3 px-1 text-[12px] text-ink-2">Web check-in opens 48 hours before departure. We&apos;ll remind you.</p>}
      </div>

      <Footer>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => go("bookings")}>
            My trips
          </Button>
          <Button onClick={() => store.set({ screen: "home", search: null })}>Done</Button>
        </div>
      </Footer>
    </div>
  );
}
