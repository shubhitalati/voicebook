"use client";

import type { BookingSummary } from "@/lib/session";
import { inr } from "@/lib/util";
import { ui, useSession } from "../session";
import { Badge, Button, Card, Footer, Icon, TopBar, availabilityLabel, availabilityTone, StepBar } from "../ui";

export function SummaryCard({ sum }: { sum: BookingSummary }) {
  const [fromTxt, toTxt] = sum.route.split(" to ");
  const place = (p: string) => {
    const m = /^(.*?) \((\w+)\)$/.exec(p ?? "");
    return m ? { city: m[1], code: m[2] } : { city: p, code: "" };
  };
  const from = place(fromTxt);
  const to = place(toTxt);
  return (
    <Card className="overflow-hidden p-0">
      <div className="p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-[12px] text-ink-2">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-sky-50 text-navy">
              <Icon name={sum.mode} className="h-4 w-4" />
            </span>
            <span className="truncate">
              {sum.title}
              {sum.class ? ` · ${sum.class}` : sum.bus_type ? ` · ${sum.bus_type}` : ""}
            </span>
          </div>
          {sum.availability && <Badge tone={availabilityTone(sum.availability)}>{availabilityLabel(sum.availability)}</Badge>}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <div>
            <div className="text-[22px] font-bold leading-none">{sum.depart}</div>
            <div className="mt-1 text-[12px] text-ink-2">
              {from.city} <span className="font-mono text-ink-3">{from.code}</span>
            </div>
          </div>
          <Icon name="arrow" className="h-5 w-5 text-sky" />
          <div className="text-right">
            <div className="text-[22px] font-bold leading-none">{sum.arrive}</div>
            <div className="mt-1 text-[12px] text-ink-2">
              {to.city} <span className="font-mono text-ink-3">{to.code}</span>
            </div>
          </div>
        </div>
        <div className="mt-3 text-[13px] font-medium text-navy">{sum.spoken_date}</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {sum.berth_preference && sum.berth_preference !== "NO_PREFERENCE" && <Badge>Berth: {sum.berth_preference.replace("_", " ").toLowerCase()}</Badge>}
          {sum.international && <Badge tone="good">Passports checked</Badge>}
        </div>
        {sum.boarding_point && (
          <div className="mt-2 rounded-xl bg-canvas px-3 py-2 text-[12px] text-ink-2">
            Board at <b className="font-semibold text-ink">{sum.boarding_point}</b> · drop at {sum.dropping_point}
          </div>
        )}
      </div>
      <div className="relative border-t border-dashed border-line px-4 py-3">
        <span className="absolute -left-2 -top-2 h-4 w-4 rounded-full border border-line bg-canvas" />
        <span className="absolute -right-2 -top-2 h-4 w-4 rounded-full border border-line bg-canvas" />
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Travellers</div>
        <div className="space-y-1.5">
          {sum.travellers.map((t) => (
            <div key={t.traveller_id} className="flex items-center justify-between text-sm">
              <span className="font-medium">{t.name}</span>
              <span className="text-xs text-ink-2">
                {[t.seat && `Seat ${t.seat}${t.seat_price ? ` (${inr(t.seat_price)})` : ""}`, t.baggage_kg && `+${t.baggage_kg} kg`].filter(Boolean).join(" · ") ||
                  (sum.mode === "flight" ? "Seat at check-in" : "")}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-line bg-canvas/60 px-4 py-3">
        {sum.lines.map((l) => (
          <div key={l.label} className="flex justify-between text-[13px] text-ink-2">
            <span>{l.label}</span>
            <span>{inr(l.amount)}</span>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-line pt-2 text-[17px] font-bold">
          <span>Total</span>
          <span>{inr(sum.total)}</span>
        </div>
      </div>
    </Card>
  );
}

export default function Summary() {
  const s = useSession();
  if (!s.summary) return null;
  const stale = s.summary.version !== s.cartVersion;
  const back = s.selection?.trip.mode === "flight" ? "baggage" : "travellers";
  return (
    <div className="flex min-h-full flex-col">
      <TopBar title="Review booking" sub="Check everything before paying" back={back} />
      {s.selection && <StepBar mode={s.selection.trip.mode} current="pay" />}
      <div className="space-y-3 p-4">
        {stale && (
          <Card className="border-warn/40 bg-warn-50">
            <div className="flex items-center gap-2 font-semibold text-warn-dark">
              <Icon name="alert" className="h-4 w-4" /> Something changed
            </div>
            <div className="mb-2 text-sm text-ink-2">Refresh the summary before paying.</div>
            <Button variant="outline" onClick={() => ui("show_booking_summary")}>
              Refresh summary
            </Button>
          </Card>
        )}
        <SummaryCard sum={s.summary.data} />
        <p className="flex items-start gap-2 px-1 text-[12px] leading-snug text-ink-2">
          <Icon name="volume" className="mt-0.5 h-4 w-4 shrink-0 text-sky" />
          VoiceBook reads this out to you. Payment happens only on the next screen, never by voice.
          {s.summary.data.international ? " Check the visa rules for your destination before you travel." : ""}
        </p>
      </div>
      <Footer>
        <Button className="w-full" disabled={stale} onClick={() => ui("show_payment_screen", { confirmation_phrase: "confirm (tapped Confirm)" })}>
          Proceed to pay {inr(s.summary.data.total)}
        </Button>
      </Footer>
    </div>
  );
}
