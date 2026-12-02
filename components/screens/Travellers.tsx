"use client";

import { useState } from "react";
import { TRAVELLERS } from "@/lib/data/people";
import { savePassport } from "@/lib/tools";
import { addMonths, shortDate } from "@/lib/util";
import { go, store, toast, ui, useSession } from "../session";
import { Badge, Button, Card, Footer, Icon, TopBar, cx, StepBar } from "../ui";

export default function Travellers() {
  const s = useSession();
  const pax = s.search?.params.passengers ?? 1;
  const [picked, setPicked] = useState<string[]>(s.travellerIds);
  const trip = s.selection?.trip;
  const intl = trip?.mode === "flight" && trip.international;
  const saved = s.travellerIds.length === pax && picked.join() === s.travellerIds.join();
  const docsOk = !intl || (s.documents?.length === pax && s.documents.every((d) => d.status === "VALID"));

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= pax ? p : [...p, id]));
  }

  function confirmTravellers() {
    const r = ui("set_travellers", { traveller_ids: picked });
    if (r.ok && intl) ui("check_documents");
  }

  function next() {
    if (trip?.mode === "flight") go("baggage");
    else ui("show_booking_summary");
  }

  return (
    <div className="flex min-h-full flex-col">
      <TopBar title="Travellers" sub={`Pick ${pax} saved traveller${pax > 1 ? "s" : ""}`} back="seats" />
      {trip && <StepBar mode={trip.mode} current="travellers" />}
      <div className="space-y-3 p-4">
        {TRAVELLERS.map((t) => {
          const on = picked.includes(t.id);
          const doc = s.documents?.find((d) => d.traveller_id === t.id);
          const passport = s.passports[t.id];
          return (
            <Card key={t.id} selected={on} onClick={() => toggle(t.id)}>
              <div className="flex items-center gap-3">
                <div className={cx("grid h-10 w-10 place-items-center rounded-full", on ? "bg-sky text-white" : "bg-canvas text-ink-3")}>
                  {on ? <Icon name="check" /> : <Icon name="user" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{t.name}</div>
                  <div className="text-xs capitalize text-ink-3">
                    {t.relation} · {t.age} · {t.gender === "F" ? "Female" : "Male"}
                  </div>
                  {intl && (
                    <div className="mt-1 text-[11px] text-ink-2">
                      {passport ? `Passport on file · expires ${shortDate(passport.expiry)} ${passport.expiry.slice(0, 4)}` : "No passport on file"}
                    </div>
                  )}
                </div>
                {doc && <Badge tone={doc.status === "VALID" ? "good" : "bad"}>{doc.status}</Badge>}
              </div>
              {doc && doc.status !== "VALID" && (
                <div className="mt-3 flex items-center justify-between rounded-xl bg-bad/5 p-2.5 text-xs text-bad">
                  <span>{doc.status === "MISSING" ? "Passport needed for this trip" : "Must be valid 6 months beyond travel"}</span>
                  <span
                    role="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      ui("open_document_form", { traveller_id: t.id });
                    }}
                    className="rounded-lg bg-bad px-2.5 py-1 font-semibold text-white"
                  >
                    Update
                  </span>
                </div>
              )}
            </Card>
          );
        })}
        {intl && (
          <p className="px-1 text-[11px] text-ink-3">
            International trip: passports are checked against the travel date. Check visa rules for {trip?.to.city} before you travel.
          </p>
        )}
      </div>
      <Footer>
        {!saved ? (
          <Button className="w-full" disabled={picked.length !== pax} onClick={confirmTravellers}>
            {picked.length === pax ? "Confirm travellers" : `Select ${pax - picked.length} more`}
          </Button>
        ) : (
          <Button className="w-full" disabled={!docsOk} onClick={next}>
            {docsOk ? (trip?.mode === "flight" ? "Continue to add-ons" : "Review booking") : "Fix passports to continue"}
          </Button>
        )}
      </Footer>
      {s.documentFormFor && <PassportForm travellerId={s.documentFormFor} />}
    </div>
  );
}

/** On-screen passport form. Numbers are typed here only, never spoken or sent to the agent. */
function PassportForm({ travellerId }: { travellerId: string }) {
  const s = useSession();
  const t = TRAVELLERS.find((x) => x.id === travellerId)!;
  const [number, setNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [err, setErr] = useState("");

  function save() {
    const r = savePassport(store, travellerId, { number, expiry, nationality: "IN" });
    if (!r.ok) return setErr(r.message);
    if (r.status !== "VALID") toast(`Saved, but still ${String(r.status).toLowerCase()} for this trip: it must be valid 6 months after travel.`);
    else toast(`Passport saved for ${t.name.split(" ")[0]}.`, "info");
  }

  return (
    <div className="absolute inset-0 z-40 flex items-end bg-ink/40">
      <div className="w-full rounded-t-3xl bg-white p-5">
        <div className="mb-1 text-lg font-semibold">Passport for {t.name}</div>
        <div className="mb-4 text-xs text-ink-3">Typed here only. VoiceBook never reads passport numbers aloud.</div>
        <label className="mb-3 block">
          <div className="mb-1 text-[11px] font-medium uppercase text-ink-3">Passport number</div>
          <input
            value={number}
            onChange={(e) => setNumber(e.target.value.toUpperCase())}
            placeholder="A1234567"
            autoComplete="off"
            maxLength={8}
            className="w-full rounded-xl border border-line px-3 py-2.5 font-mono tracking-widest outline-none focus:border-sky"
          />
        </label>
        <label className="mb-3 block">
          <div className="mb-1 text-[11px] font-medium uppercase text-ink-3">Expiry date</div>
          <input
            type="date"
            value={expiry}
            min={s.today}
            onChange={(e) => setExpiry(e.target.value)}
            className="w-full rounded-xl border border-line px-3 py-2.5 outline-none focus:border-sky"
          />
          {s.selection && <div className="mt-1 text-[11px] text-ink-3">Needs to be after {shortDate(addMonths(s.selection.trip.date, 6))} {addMonths(s.selection.trip.date, 6).slice(0, 4)}.</div>}
        </label>
        {err && <div className="mb-3 text-sm text-bad">{err}</div>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => store.set({ documentFormFor: null })}>
            Cancel
          </Button>
          <Button onClick={save}>Save passport</Button>
        </div>
      </div>
    </div>
  );
}
