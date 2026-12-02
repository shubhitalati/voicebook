"use client";

import { useState } from "react";
import { initialState, nowLocal } from "@/lib/session";
import { localToday } from "@/lib/util";
import { clearTranscript, useVoice, voice, VoiceProvider } from "./voice";
import { ListeningOverlay, MIC_LABEL, Transcript, VoiceBar } from "./VoiceUI";
import { store, useSession, useToasts } from "./session";
import { Card, TopBar, cx } from "./ui";
import Home from "./screens/Home";
import Results from "./screens/Results";
import Seats from "./screens/Seats";
import Travellers from "./screens/Travellers";
import Baggage from "./screens/Baggage";
import Summary from "./screens/Summary";
import { Confirmed, Payment } from "./screens/Payment";
import { BoardingPasses, Bookings, CheckIn } from "./screens/Bookings";

function Manual() {
  const s = useSession();
  return (
    <div className="flex min-h-full flex-col">
      <TopBar title="Book manually" sub="Pre-filled from your conversation" back="home" />
      <div className="space-y-3 p-4">
        <Card>
          <div className="text-sm text-ink-2">Reason</div>
          <div className="font-medium">{s.manual?.reason}</div>
        </Card>
        <Card>
          <div className="mb-2 text-sm text-ink-2">Details carried over</div>
          {s.manual && Object.keys(s.manual.prefill).length > 0 ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {Object.entries(s.manual.prefill).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="capitalize text-ink-3">{k.replace("_", " ")}</dt>
                  <dd className="font-medium">{Array.isArray(v) ? v.join(", ") : String(v)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div className="text-sm text-ink-3">Nothing yet.</div>
          )}
        </Card>
        <p className="px-1 text-xs text-ink-3">The standard booking screens would open here in the real app.</p>
      </div>
    </div>
  );
}

const SCREENS = {
  home: Home,
  results: Results,
  seats: Seats,
  travellers: Travellers,
  baggage: Baggage,
  summary: Summary,
  payment: Payment,
  confirmed: Confirmed,
  bookings: Bookings,
  checkin: CheckIn,
  "boarding-pass": BoardingPasses,
  manual: Manual,
} as const;

function Toasts() {
  const toasts = useToasts();
  return (
    <div className="pointer-events-none absolute inset-x-3 top-16 z-50 space-y-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cx(
            "rounded-xl px-3.5 py-2.5 text-[13px] font-medium shadow-lg",
            t.kind === "error" ? "bg-ink text-white" : "bg-warn text-ink",
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Side panel: live transcript and every tool call (taps and agent) with args and result. */
function Console() {
  const s = useSession();
  const { mic, provider } = useVoice();
  const [tab, setTab] = useState<"transcript" | "log">("transcript");
  const [open, setOpen] = useState<number | null>(null);
  const entries = [...s.log].reverse();
  return (
    <aside className="hidden h-[min(844px,calc(100dvh-4rem))] w-[400px] flex-col overflow-hidden rounded-[28px] bg-[#0f1a33] text-[12px] text-slate-200 shadow-xl lg:flex">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <div className="flex gap-3 text-sm font-semibold">
            {(["transcript", "log"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={tab === t ? "text-white" : "text-slate-500 hover:text-slate-300"}>
                {t === "transcript" ? "Transcript" : `Tool log (${s.log.length})`}
              </button>
            ))}
          </div>
          <div className="text-[11px] text-slate-400">
            Agent: {MIC_LABEL[mic]}{provider ? ` (${provider})` : ""} · cart v{s.cartVersion} · summary {s.summary ? `v${s.summary.version}` : "none"}
          </div>
        </div>
        <button
          onClick={() => {
            voice.stop();
            clearTranscript();
            store.reset(initialState(localToday(), nowLocal()));
          }}
          className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] hover:bg-white/10"
        >
          Reset session
        </button>
      </div>
      {tab === "transcript" ? (
        <div className="min-h-0 flex-1">
          <Transcript />
        </div>
      ) : (
      <div className="no-scrollbar flex-1 space-y-1.5 overflow-y-auto p-3 font-mono">
        {entries.length === 0 && <div className="p-2 text-slate-500">No tool calls yet. Search for a trip.</div>}
        {entries.map((e, i) => {
          const ok = (e.result as { ok?: boolean })?.ok !== false;
          const err = (e.result as { error?: string })?.error;
          return (
            <div key={s.log.length - i} className="rounded-lg bg-white/5">
              <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left">
                <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", ok ? "bg-emerald-400" : "bg-rose-400")} />
                <span className="text-sky-300">{e.tool}</span>
                <span className="text-slate-500">{e.source}</span>
                {err && <span className="ml-auto truncate text-rose-300">{err}</span>}
              </button>
              {open === i && (
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all border-t border-white/10 px-2.5 py-2 text-[11px] text-slate-300">
                  {JSON.stringify({ args: e.args, result: e.result }, null, 1)}
                </pre>
              )}
            </div>
          );
        })}
      </div>
      )}
    </aside>
  );
}

function Shell() {
  const s = useSession();
  const ScreenComp = SCREENS[s.screen];
  return (
    <main className="flex min-h-dvh items-start justify-center gap-6 sm:py-8">
      <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-canvas sm:h-[min(844px,calc(100dvh-4rem))] sm:w-[390px] sm:rounded-[28px] sm:shadow-xl">
        <Toasts />
        <div className="no-scrollbar flex flex-1 flex-col overflow-y-auto" key={s.screen}>
          <ScreenComp />
        </div>
        <VoiceBar />
        <ListeningOverlay />
      </div>
      <Console />
    </main>
  );
}


export default function App() {
  return (
    <VoiceProvider>
      <Shell />
    </VoiceProvider>
  );
}
