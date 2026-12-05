"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "./session";
import { Icon, cx } from "./ui";
import { clearTranscript, refreshTtsStatus, setTtsVoice, useVoice, voice, type MicState } from "./voice";
import { VOICES } from "@/lib/tts";

export const MIC_LABEL: Record<MicState, string> = {
  idle: "Hold to talk",
  connecting: "Connecting…",
  listening: "Listening… let go to send",
  transcribing: "Transcribing…",
  thinking: "Thinking…",
  speaking: "Speaking",
  text: "Hold to talk",
};

const MIC_COLOR: Record<MicState, string> = {
  idle: "bg-sky",
  connecting: "bg-ink-3",
  listening: "bg-sky",
  transcribing: "bg-navy",
  thinking: "bg-navy",
  speaking: "bg-sky",
  text: "bg-sky",
};

/** Push-to-talk mic: hold to record, let go to send. `size="lg"` on Home, `sm` floating elsewhere. */
export function MicButton({ size = "lg", onDark = false }: { size?: "lg" | "sm"; onDark?: boolean }) {
  const { mic } = useVoice();
  const recording = mic === "listening";
  const lg = size === "lg";
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    void voice.pressStart();
  };
  const end = () => voice.pressEnd();
  return (
    <button
      onPointerDown={start}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          void voice.pressStart();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") voice.pressEnd();
      }}
      aria-label={recording ? "Recording. Release to send" : "Hold to talk to VoiceBook"}
      aria-pressed={recording}
      className={cx(
        "relative grid touch-none select-none place-items-center rounded-full text-white transition",
        recording ? "scale-110" : "hover:scale-105",
        MIC_COLOR[mic],
        lg ? cx("h-[76px] w-[76px] ring-[6px]", onDark ? "ring-white/10" : "ring-canvas shadow-[0_8px_22px_rgba(0,186,242,0.35)]") : "h-12 w-12 shadow-[0_6px_16px_rgba(0,46,110,0.25)]",
      )}
    >
      {(recording || mic === "speaking") && (
        <>
          <span className="vb-ring absolute inset-0 rounded-full border-2 border-sky" />
          <span className="vb-ring absolute inset-0 rounded-full border-2 border-sky [animation-delay:0.8s]" />
        </>
      )}
      {mic === "thinking" || mic === "transcribing" ? (
        <span className="relative flex gap-1" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="vb-bar h-3 w-1 rounded-full bg-white" style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </span>
      ) : (
        <Icon name="mic" className={cx("relative", lg ? "h-8 w-8" : "h-6 w-6")} />
      )}
    </button>
  );
}

/** Floating mic, a type-instead box, and the agent's latest line, on every screen except Home. */
export function VoiceBar() {
  const { mic, lastAgentLine, channel, partial } = useVoice();
  const s = useSession();
  const [typing, setTyping] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(false);
  // Each new reply starts small, so the screen behind it (results, seat map) stays visible.
  const [seenLine, setSeenLine] = useState(lastAgentLine);
  if (lastAgentLine !== seenLine) {
    setSeenLine(lastAgentLine);
    setExpanded(false);
    setHidden(false);
  }
  if (s.screen === "home") return null;
  const live = mic !== "idle";
  const showTyping = typing || channel !== null;
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-[84px] z-30 flex flex-col items-end gap-2">
      {partial && (
        <div className="pointer-events-auto max-w-[85%] rounded-2xl rounded-br-sm bg-sky px-3.5 py-2 text-[13px] text-white">{partial}…</div>
      )}
      {live && !partial && lastAgentLine && !hidden && (
        <div className="pointer-events-auto flex max-w-[88%] items-start gap-2 rounded-2xl border border-sky-100 bg-white py-2.5 pl-3 pr-1.5 text-[13px] leading-snug text-ink shadow-[0_6px_20px_rgba(0,46,110,0.12)]">
          <Icon name="volume" className="mt-0.5 h-4 w-4 shrink-0 text-sky" />
          <button onClick={() => setExpanded((x) => !x)} className="min-w-0 flex-1 text-left" aria-expanded={expanded}>
            <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-sky-dark">{MIC_LABEL[mic]}</span>
            <span className={cx("whitespace-pre-line", expanded ? "block max-h-36 overflow-y-auto" : "line-clamp-2")}>{lastAgentLine.trim()}</span>
            <span className="mt-0.5 block text-[11px] font-medium text-sky-dark">{expanded ? "Show less" : "Show full reply"}</span>
          </button>
          <button onClick={() => setHidden(true)} aria-label="Hide reply" className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-canvas hover:text-ink">
            <Icon name="x" className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <div className="pointer-events-auto flex w-full items-center justify-end gap-2">
        {showTyping ? (
          <ChatInput autoFocus compact onClose={channel === "text" ? undefined : () => setTyping(false)} />
        ) : (
          <button
            onClick={() => setTyping(true)}
            aria-label="Type to VoiceBook"
            className="grid h-10 w-10 place-items-center rounded-full bg-white text-sky-dark shadow-[0_6px_16px_rgba(0,46,110,0.15)] ring-1 ring-line hover:bg-sky-50"
          >
            <Icon name="keyboard" className="h-5 w-5" />
          </button>
        )}
        <MicButton size="sm" />
      </div>
    </div>
  );
}

/** Text box that talks to the same agent. Starts a text-only chat, or types into a live voice call. */
export function ChatInput({
  autoFocus,
  compact,
  dark,
  onClose,
}: {
  autoFocus?: boolean;
  compact?: boolean;
  dark?: boolean;
  onClose?: () => void;
}) {
  const { mic, channel } = useVoice();
  const [text, setText] = useState("");
  const busy = mic === "connecting" || mic === "thinking";
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    void voice.sendText(text);
    setText("");
  }
  return (
    <form
      onSubmit={submit}
      className={cx(
        "flex flex-1 items-center gap-1.5 rounded-full p-1 pl-4",
        dark ? "bg-white/10" : "bg-white shadow-lg ring-1 ring-line",
        compact ? "h-11" : "h-12",
      )}
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus={autoFocus}
        aria-label="Message VoiceBook"
        placeholder={channel === "voice" ? "Or type here…" : busy ? "VoiceBook is replying…" : "Type a message…"}
        className={cx("min-w-0 flex-1 bg-transparent text-[14px] outline-none", dark ? "text-white placeholder:text-slate-500" : "text-ink placeholder:text-ink-3")}
      />
      {channel === "text" && (
        <button type="button" onClick={() => voice.stop()} className={cx("rounded-full px-2 text-[11px] font-medium", dark ? "text-slate-400 hover:text-white" : "text-ink-3 hover:text-ink")}>
          End
        </button>
      )}
      {onClose && !text && (
        <button type="button" onClick={onClose} aria-label="Close" className="px-1 text-ink-3 hover:text-ink">
          ×
        </button>
      )}
      <button type="submit" aria-label="Send" disabled={!text.trim()} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky text-white disabled:opacity-40">
        <Icon name="send" className="h-4 w-4" />
      </button>
    </form>
  );
}

/** Live transcript for the side panel. */
export function Transcript() {
  const { transcript, mic, lastLogFile } = useVoice();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [transcript.length]);
  return (
    <div className="flex h-full flex-col">
      <div className="no-scrollbar flex-1 space-y-2 overflow-y-auto p-3">
        {transcript.length === 0 && (
          <div className="p-2 text-slate-500">
            {mic === "idle" ? "Tap the mic to talk, or type below. The conversation shows here." : "Listening…"}
          </div>
        )}
        {transcript.map((l) =>
          l.role === "event" ? (
            <div key={l.id} className="text-center text-[11px] text-slate-500">
              {l.text}
            </div>
          ) : (
            <div key={l.id} className={cx("flex", l.role === "user" ? "justify-end" : "justify-start")}>
              <div
                className={cx(
                  "max-w-[85%] rounded-2xl px-3 py-2 text-[13px] leading-snug",
                  l.role === "user" ? "rounded-br-sm bg-sky text-white" : "rounded-bl-sm bg-white/10 text-slate-100",
                )}
              >
                {l.text}
              </div>
            </div>
          ),
        )}
        <div ref={end} />
      </div>
      <div className="space-y-1.5 border-t border-white/10 p-3">
        <ChatInput dark />
        <div className="flex justify-between px-1 text-[10px] text-slate-500">
          <span className="truncate">{lastLogFile ? `Saved to ${lastLogFile}` : "Each session is saved to logs/"}</span>
          {transcript.length > 0 && (
            <button onClick={clearTranscript} className="shrink-0 hover:text-white">
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Shown where the browser can't record audio. */
export function VoiceSupportNote() {
  const { support } = useVoice();
  if (support.recorder) return null;
  return (
    <div className="mx-4 mt-2 rounded-xl bg-warn/15 px-3 py-2 text-center text-xs text-warn-dark">
      This browser can&apos;t record from the microphone. Type your request below.
    </div>
  );
}

/** Gear button + sheet: choose the reply voice, check Pocket TTS, play a sample. */
export function VoiceSettings() {
  const { ttsVoice, tts, speakingWith, mic } = useVoice();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) void refreshTtsStatus();
  }, [open]);
  const chosen = VOICES.find((v) => v.id === ttsVoice);
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="Voice settings" className="grid h-8 w-8 place-items-center rounded-full bg-white/10 hover:bg-white/20">
        <Icon name="gear" className="h-4 w-4" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:absolute" onClick={() => setOpen(false)}>
          <div className="w-full max-w-[390px] rounded-t-3xl bg-white p-5 text-ink" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 text-lg font-semibold">Voice settings</div>
            <div className="mb-4 text-xs text-ink-3">Replies are spoken on this Mac with Pocket TTS. Nothing leaves your computer.</div>
            <label className="mb-3 block">
              <div className="mb-1 text-[11px] font-medium uppercase text-ink-3">Reply voice</div>
              <select
                value={ttsVoice}
                onChange={(e) => setTtsVoice(e.target.value)}
                className="w-full rounded-xl border border-line px-3 py-2.5 text-[15px] outline-none focus:border-sky"
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <ul className="mb-4 space-y-1 text-xs">
              <li className="flex justify-between">
                <span className="text-ink-2">Pocket TTS</span>
                <span className={tts.online ? "text-good" : "text-bad"}>{tts.online == null ? "checking…" : tts.online ? "running" : "not running: browser voice is used"}</span>
              </li>
              <li className="flex justify-between">
                <span className="text-ink-2">Your voice (voices/me.wav)</span>
                <span className={tts.customVoice ? "text-good" : "text-ink-3"}>{tts.customVoice ? "found" : "not added"}</span>
              </li>
              {speakingWith && (
                <li className="flex justify-between">
                  <span className="text-ink-2">Last reply spoken with</span>
                  <span>{speakingWith === "browser" ? "browser voice" : VOICES.find((v) => v.id === speakingWith)?.label ?? speakingWith}</span>
                </li>
              )}
            </ul>
            {chosen?.kind === "custom" && !tts.customVoice && (
              <p className="mb-3 rounded-xl bg-warn/15 p-2.5 text-xs text-warn-dark">
                Record 10-20 seconds of yourself speaking clearly, save it as voices/me.wav in the project, and enable voice cloning (see README). Until then Alba is used.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => (mic === "speaking" ? voice.stopSpeaking() : void voice.preview())}
                className="h-11 rounded-xl border border-sky text-sm font-semibold text-sky"
              >
                {mic === "speaking" ? "Stop" : "Play sample"}
              </button>
              <button onClick={() => setOpen(false)} className="h-11 rounded-xl bg-sky text-sm font-semibold text-white">
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Full-screen "Listening" view while the mic is held, and "Transcribing" right after.
 * pointer-events-none so the held mic button underneath still gets its release.
 */
export function ListeningOverlay() {
  const { mic } = useVoice();
  if (mic !== "listening" && mic !== "transcribing") return null;
  const listening = mic === "listening";
  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center bg-white/95 backdrop-blur-sm" role="status" aria-live="polite">
      <div className="mt-24 text-[13px] font-medium text-ink-2">{listening ? "Listening…" : "Got it. Working out your trip…"}</div>
      <div className="relative mt-10 grid h-28 w-28 place-items-center">
        {listening && (
          <>
            <span className="vb-ring absolute inset-0 rounded-full border-2 border-sky" />
            <span className="vb-ring absolute inset-0 rounded-full border-2 border-sky [animation-delay:0.8s]" />
          </>
        )}
        <span className={cx("vb-pop relative grid h-28 w-28 place-items-center rounded-full text-white", listening ? "bg-sky" : "bg-navy")}>
          <Icon name="mic" className="h-11 w-11" />
        </span>
      </div>
      <div className="mt-9 flex h-8 items-end gap-1" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <span
            key={i}
            className={cx("w-1.5 rounded-full", listening ? "vb-bar bg-sky" : "bg-sky-100")}
            style={{ height: `${10 + ((i * 7) % 22)}px`, animationDelay: `${(i % 4) * 0.12}s` }}
          />
        ))}
      </div>
      <div className="mt-8 px-10 text-center text-[13px] leading-relaxed text-ink-3">
        {listening ? "Say the whole trip in one go, e.g. \u201cDelhi to Jaipur this Saturday, me and Mummy, 3AC\u201d" : "Transcribing on this Mac with Whisper"}
      </div>
      <div className="absolute bottom-8 text-[12px] font-medium text-ink-3">{listening ? "Let go to send" : ""}</div>
    </div>
  );
}
