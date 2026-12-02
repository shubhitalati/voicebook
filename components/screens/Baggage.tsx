"use client";

import { BAGGAGE_OPTIONS } from "@/lib/data/inventory";
import { TRAVELLERS } from "@/lib/data/people";
import { inr } from "@/lib/util";
import { ui, useSession } from "../session";
import { Button, Card, Chip, Footer, Icon, TopBar, StepBar } from "../ui";

export default function Baggage() {
  const s = useSession();
  const trip = s.selection?.trip;
  if (!trip || trip.mode !== "flight") return null;
  const options = BAGGAGE_OPTIONS(trip.international);
  const total = Object.values(s.baggage).reduce((a, id) => a + (options.find((o) => o.id === id)?.price ?? 0), 0);

  return (
    <div className="flex min-h-full flex-col">
      <TopBar title="Extra baggage" sub={trip.international ? "30 kg check-in included" : "15 kg check-in included"} back="travellers" />
      <StepBar mode="flight" current="addons" />
      <div className="space-y-3 p-4">
        {s.travellerIds.map((tid) => {
          const t = TRAVELLERS.find((x) => x.id === tid)!;
          const current = s.baggage[tid];
          return (
            <Card key={tid}>
              <div className="mb-3 flex items-center gap-2">
                <Icon name="bag" className="h-4 w-4 text-sky" />
                <span className="font-semibold">{t.name}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Chip active={!current} onClick={() => current && ui("add_baggage", { traveller_id: tid, baggage_option_id: "NONE" })}>
                  None
                </Chip>
                {options.map((o) => (
                  <Chip key={o.id} active={current === o.id} onClick={() => ui("add_baggage", { traveller_id: tid, baggage_option_id: o.id })}>
                    +{o.kg} kg · {inr(o.price)}
                  </Chip>
                ))}
              </div>
            </Card>
          );
        })}
        <p className="px-1 text-[11px] text-ink-3">Prices are per traveller and set by the airline.</p>
      </div>
      <Footer>
        {total > 0 && (
          <div className="mb-2 flex justify-between text-sm">
            <span className="text-ink-2">Extra baggage</span>
            <span className="font-semibold">+{inr(total)}</span>
          </div>
        )}
        <Button className="w-full" onClick={() => ui("show_booking_summary")}>
          Review booking
        </Button>
      </Footer>
    </div>
  );
}
