"use client";

import { useState } from "react";
import type { Mode } from "@/lib/types";
import { citiesFor } from "@/lib/data/places";
import { USER } from "@/lib/data/people";
import { addDays, shortDate } from "@/lib/util";
import { checkInStatus } from "@/lib/tools";
import { go, ui, useSession } from "../session";
import { useVoice, voice } from "../voice";
import { ChatInput, MIC_LABEL, MicButton, VoiceSettings, VoiceSupportNote } from "../VoiceUI";
import { Badge, Button, Card, Icon, MODE_LABEL, cx } from "../ui";

/** Tap-to-send examples, one per mode, so people learn that voice handles all three. */
const TRY_SAYING: { mode: Mode; text: string }[] = [
  { mode: "train", text: "Delhi to Jaipur this Saturday, 3AC" },
  { mode: "bus", text: "Mumbai se Goa bus kal raat" },
  { mode: "flight", text: "Mumbai to Dubai on 20 December, non-stop" },
];

const DEFAULT_ROUTE: Record<Mode, [string, string]> = {
  train: ["Delhi", "Jaipur"],
  bus: ["Bengaluru", "Hyderabad"],
  flight: ["Mumbai", "Dubai"],
};

export default function Home() {
  const s = useSession();
  const { mic, lastAgentLine, partial } = useVoice();
  const prev = s.search?.params;
  const [mode, setMode] = useState<Mode>(prev?.mode ?? "train");
  const [from, setFrom] = useState(s.search?.from ?? DEFAULT_ROUTE[mode][0]);
  const [to, setTo] = useState(s.search?.to ?? DEFAULT_ROUTE[mode][1]);
  const [date, setDate] = useState(prev?.date ?? addDays(s.today, 5));
  const [pax, setPax] = useState(prev?.passengers ?? 1);
  const [cls, setCls] = useState(prev?.filters.class ?? "");
  const [busType, setBusType] = useState(prev?.filters.bus_type ?? "");
  const [nonStop, setNonStop] = useState(prev?.filters.stops === 0);

  const cities = citiesFor(mode);

  function switchMode(m: Mode) {
    setMode(m);
    setFrom(DEFAULT_ROUTE[m][0]);
    setTo(DEFAULT_ROUTE[m][1]);
  }

  function search() {
    const filters: Record<string, unknown> = {};
    if (mode === "train" && cls) filters.class = cls;
    if (mode === "bus" && busType) filters.bus_type = busType;
    if (mode === "flight" && nonStop) filters.stops = 0;
    ui("search_trips", { mode, origin: from, destination: to, date, passengers: pax, filters });
  }

  const upcoming = [...s.bookings].filter((b) => b.date >= s.today).sort((a, b) => (a.date + a.depart).localeCompare(b.date + b.depart))[0];
  const upcomingCheckIn = upcoming ? checkInStatus(s, upcoming) : null;

  return (
    <div className="flex min-h-full flex-col">
      <div className="bg-navy px-5 pb-12 pt-5 text-white">
        <div className="flex items-center justify-between">
          <div className="text-[17px] font-bold tracking-tight">
            Voice<span className="text-sky">Book</span>
          </div>
          <div className="flex items-center gap-2">
            <VoiceSettings />
            <button onClick={() => go("bookings")} className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20">
              <Icon name="ticket" className="h-4 w-4" /> My trips
            </button>
          </div>
        </div>
        <div className="mt-4 text-[20px] font-bold leading-tight">Hi {USER.name}, where to?</div>
      </div>

      <div className="-mt-9 px-4">
        <Card className="p-0 shadow-[0_6px_20px_rgba(0,46,110,0.10)]">
          <div className="grid grid-cols-3 border-b border-line" role="tablist" aria-label="Travel mode">
            {(["train", "bus", "flight"] as Mode[]).map((m) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                onClick={() => switchMode(m)}
                className={cx(
                  "flex items-center justify-center gap-1.5 py-3 text-[13px] font-semibold transition",
                  mode === m ? "border-b-2 border-sky text-navy" : "text-ink-3 hover:text-ink-2",
                )}
              >
                <Icon name={m} className="h-4 w-4" />
                {MODE_LABEL[m]}
              </button>
            ))}
          </div>
          <div className="space-y-3 p-4">
            <div className="relative grid gap-2">
              <Field label="From">
                <select value={from} onChange={(e) => setFrom(e.target.value)} className="w-full bg-transparent text-[15px] font-semibold outline-none">
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="To">
                <select value={to} onChange={(e) => setTo(e.target.value)} className="w-full bg-transparent text-[15px] font-semibold outline-none">
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <button
                aria-label="Swap from and to"
                onClick={() => {
                  setFrom(to);
                  setTo(from);
                }}
                className="absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-line bg-white text-sky-dark"
              >
                <Icon name="swap" className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Field label="Date">
                <input
                  type="date"
                  value={date}
                  min={s.today}
                  max={addDays(s.today, 29)}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full bg-transparent text-[15px] font-semibold outline-none"
                />
              </Field>
              <Field label="Travellers">
                <select value={pax} onChange={(e) => setPax(Number(e.target.value))} className="bg-transparent text-[15px] font-semibold outline-none">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {mode === "train" && (
              <Field label="Class">
                <select value={cls} onChange={(e) => setCls(e.target.value)} className="w-full bg-transparent text-[15px] font-semibold outline-none">
                  <option value="">All classes</option>
                  <option value="SL">Sleeper (SL)</option>
                  <option value="3A">AC 3 Tier (3A)</option>
                  <option value="2A">AC 2 Tier (2A)</option>
                  <option value="1A">AC First (1A)</option>
                  <option value="CC">AC Chair Car (CC)</option>
                </select>
              </Field>
            )}
            {mode === "bus" && (
              <Field label="Bus type">
                <select value={busType} onChange={(e) => setBusType(e.target.value)} className="w-full bg-transparent text-[15px] font-semibold outline-none">
                  <option value="">Any</option>
                  <option value="ac_sleeper">AC Sleeper</option>
                  <option value="ac_seater">AC Seater</option>
                  <option value="non_ac_sleeper">Non-AC Sleeper</option>
                  <option value="non_ac_seater">Non-AC Seater</option>
                </select>
              </Field>
            )}
            {mode === "flight" && (
              <label className="flex items-center gap-2 px-1 text-sm font-medium text-ink-2">
                <input type="checkbox" checked={nonStop} onChange={(e) => setNonStop(e.target.checked)} className="h-4 w-4 accent-sky" />
                Non-stop only
              </label>
            )}

            <Button onClick={search} className="w-full">
              Search {mode === "bus" ? "buses" : `${MODE_LABEL[mode].toLowerCase()}s`}
            </Button>
          </div>
        </Card>
      </div>

      <div className="mt-5 px-4">
        <div className="rounded-2xl border border-sky/30 bg-gradient-to-b from-sky-50 to-white p-4">
          <div className="flex items-center gap-4">
            <MicButton />
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-bold text-ink">Or just say it</div>
              <div className="text-[12px] leading-snug text-ink-2">Trains, buses or flights, in English or Hinglish.</div>
              <div className="mt-1 text-[12px] font-medium text-sky-dark">{MIC_LABEL[mic]}</div>
            </div>
          </div>
          {partial ? (
            <div className="mt-3 rounded-2xl bg-sky px-4 py-2.5 text-sm text-white">{partial}…</div>
          ) : (
            mic !== "idle" &&
            lastAgentLine && (
              <div className="mt-3 flex gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-[13px] leading-snug text-ink">
                <Icon name="volume" className="mt-0.5 h-4 w-4 shrink-0 text-sky" />
                <span className="whitespace-pre-line">{lastAgentLine}</span>
              </div>
            )
          )}
          <div className="mt-3 flex">
            <ChatInput />
          </div>
          <div className="mb-1.5 mt-4 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Try saying</div>
          <div className="space-y-1.5">
            {TRY_SAYING.map((t) => (
              <button
                key={t.text}
                onClick={() => void voice.sendText(t.text)}
                className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-white px-3 py-2 text-left text-[13px] text-ink transition hover:border-sky"
              >
                <Icon name={t.mode} className="h-4 w-4 shrink-0 text-navy" />
                <span className="flex-1">&ldquo;{t.text}&rdquo;</span>
                <Icon name="arrow" className="h-3.5 w-3.5 text-ink-3" />
              </button>
            ))}
          </div>
        </div>
        <VoiceSupportNote />
      </div>

      {upcoming && (
        <div className="mt-5 px-4">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Upcoming trip</div>
          <Card onClick={() => go("bookings")} className="flex items-center justify-between p-3.5">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-sky-50 text-navy">
                <Icon name={upcoming.mode} className="h-5 w-5" />
              </span>
              <div>
                <div className="font-mono text-[14px] text-ink">
                  {upcoming.from.code} → {upcoming.to.code}
                </div>
                <div className="text-[12px] text-ink-2">
                  {shortDate(upcoming.date)} · {upcoming.depart} · {upcoming.operator} {upcoming.number}
                </div>
              </div>
            </div>
            {upcomingCheckIn?.status === "OPEN" ? (
              <Badge tone="info">Check in</Badge>
            ) : upcomingCheckIn?.status === "CHECKED_IN" ? (
              <Badge tone="good">Checked in</Badge>
            ) : (
              <Icon name="arrow" className="h-4 w-4 text-ink-3" />
            )}
          </Card>
        </div>
      )}

      <p className="px-5 pb-6 pt-4 text-center text-[11px] text-ink-3">Prototype on mock inventory. No real bookings or payments.</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block rounded-xl border border-line bg-white px-3 py-2 focus-within:border-sky">
      <div className="text-[11px] font-medium uppercase tracking-wide text-ink-3">{label}</div>
      {children}
    </label>
  );
}

