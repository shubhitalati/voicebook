"use client";

import type { ReactNode } from "react";
import type { Mode } from "@/lib/types";
import { go } from "./session";
import type { Screen } from "@/lib/session";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function TopBar({ title, sub, back }: { title: string; sub?: string; back?: Screen }) {
  return (
    <div className="sticky top-0 z-10 flex shrink-0 items-center gap-3 bg-navy px-4 pb-3 pt-4 text-white">
      {back && (
        <button aria-label="Back" onClick={() => go(back)} className="-ml-1 rounded-full p-1 hover:bg-white/10">
          <Icon name="back" />
        </button>
      )}
      <div className="min-w-0">
        <div className="truncate text-[17px] font-bold">{title}</div>
        {sub && <div className="truncate text-xs text-white/75">{sub}</div>}
      </div>
    </div>
  );
}

export function Card({ children, className, onClick, selected }: { children: ReactNode; className?: string; onClick?: () => void; selected?: boolean }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      className={cx(
        "block w-full rounded-2xl border border-line bg-white p-4 text-left",
        onClick && "transition hover:border-sky-100 hover:shadow-[0_2px_10px_rgba(0,46,110,0.08)] active:scale-[0.99]",
        selected && "ring-2 ring-sky",
        className,
      )}
    >
      {children}
    </Tag>
  );
}

export function Button({
  children,
  onClick,
  disabled,
  variant = "primary",
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "primary" | "ghost" | "outline";
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "h-12 rounded-xl px-5 text-[15px] font-bold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40",
        variant === "primary" && "bg-sky text-white hover:bg-sky-dark",
        variant === "outline" && "border border-sky bg-white text-sky-dark hover:bg-sky-50",
        variant === "ghost" && "text-sky-dark hover:bg-sky-50",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Chip({ children, active, onClick }: { children: ReactNode; active?: boolean; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-medium transition",
        active ? "border-sky bg-sky text-white" : "border-line bg-white text-ink-2 hover:border-sky-100",
      )}
    >
      {children}
    </button>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "good" | "warn" | "bad" | "neutral" | "info" }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
        tone === "good" && "bg-good-50 text-good",
        tone === "warn" && "bg-warn-50 text-warn-dark",
        tone === "bad" && "bg-bad-50 text-bad",
        tone === "info" && "bg-sky-50 text-navy",
        tone === "neutral" && "bg-canvas text-ink-2",
      )}
    >
      {children}
    </span>
  );
}

/** Sticky footer for the main action on a screen. */
export function Footer({ children }: { children: ReactNode }) {
  return <div className="sticky bottom-0 z-10 mt-auto border-t border-line bg-white px-4 py-3">{children}</div>;
}

/** Railway codes in plain words: "AVAILABLE 34" -> "34 available", "RAC 4" -> "RAC 4 · may not confirm". */
export function availabilityLabel(text: string): string {
  const n = text.match(/\d+/)?.[0];
  if (text.startsWith("AVAILABLE")) return `${n} available`;
  if (text.startsWith("RAC")) return `RAC ${n} · may not confirm`;
  if (text.startsWith("WL")) return `Waitlist ${n}`;
  return text;
}

/** Booking progress: Trip > Seats > Travellers > (Add-ons, flights) > Pay. */
export function StepBar({ mode, current }: { mode: Mode; current: "seats" | "travellers" | "addons" | "pay" }) {
  const steps = ["trip", "seats", "travellers", ...(mode === "flight" ? ["addons"] : []), "pay"];
  const label: Record<string, string> = { trip: "Trip", seats: mode === "train" ? "Berth" : "Seats", travellers: "Travellers", addons: "Add-ons", pay: "Pay" };
  const at = steps.indexOf(current);
  return (
    <ol aria-label="Booking steps" className="flex shrink-0 items-center gap-1 border-b border-line bg-white px-4 py-2.5 text-[11px] font-medium">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-1" aria-current={i === at ? "step" : undefined}>
          {i > 0 && <span className={cx("h-px w-3", i <= at ? "bg-good" : "bg-line")} />}
          <span
            className={cx(
              "flex items-center gap-1",
              i < at && "text-good",
              i === at && "text-navy",
              i > at && "text-ink-3",
            )}
          >
            {i < at ? <Icon name="check" className="h-3.5 w-3.5" /> : <span className={cx("grid h-3.5 w-3.5 place-items-center rounded-full text-[9px]", i === at ? "bg-navy text-white" : "border border-ink-3")}>{i + 1}</span>}
            {label[s]}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function availabilityTone(text: string): "good" | "warn" | "bad" {
  if (text.startsWith("AVAILABLE")) return "good";
  if (text.startsWith("RAC")) return "warn";
  return "bad";
}

export const MODE_LABEL: Record<Mode, string> = { train: "Train", bus: "Bus", flight: "Flight" };

export function Icon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const common = { className, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, viewBox: "0 0 24 24" };
  switch (name) {
    case "back":
      return <svg {...common}><path d="M15 18l-6-6 6-6" /></svg>;
    case "mic":
      return <svg {...common}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></svg>;
    case "train":
      return <svg {...common}><rect x="5" y="3" width="14" height="14" rx="3" /><path d="M5 11h14M9 21l1.5-4M15 21l-1.5-4" /><circle cx="9" cy="14" r=".5" /><circle cx="15" cy="14" r=".5" /></svg>;
    case "bus":
      return <svg {...common}><rect x="4" y="3" width="16" height="15" rx="3" /><path d="M4 10h16M7 21v-3M17 21v-3" /><circle cx="8" cy="14" r=".5" /><circle cx="16" cy="14" r=".5" /></svg>;
    case "flight":
      return <svg {...common}><path d="M10.5 19.5L12 22l1.5-2.5V14l8 2.5v-2L13.5 9V4a1.5 1.5 0 00-3 0v5l-8 5.5v2l8-2.5z" /></svg>;
    case "swap":
      return <svg {...common}><path d="M7 4v16M3 8l4-4 4 4M17 20V4M21 16l-4 4-4-4" /></svg>;
    case "ticket":
      return <svg {...common}><path d="M3 8a2 2 0 002-2h14a2 2 0 002 2v2a2 2 0 000 4v2a2 2 0 00-2 2H5a2 2 0 00-2-2v-2a2 2 0 000-4z" /></svg>;
    case "check":
      return <svg {...common}><path d="M5 12l5 5L20 7" /></svg>;
    case "alert":
      return <svg {...common}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /></svg>;
    case "user":
      return <svg {...common}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></svg>;
    case "gear":
      return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></svg>;
    case "keyboard":
      return <svg {...common}><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></svg>;
    case "send":
      return <svg {...common}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    case "arrow":
      return <svg {...common}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    case "x":
      return <svg {...common}><path d="M6 6l12 12M18 6L6 18" /></svg>;
    case "calendar":
      return <svg {...common}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4M12 13v4M10 15h4" /></svg>;
    case "share":
      return <svg {...common}><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" /></svg>;
    case "volume":
      return <svg {...common}><path d="M4 9v6h4l5 4V5L8 9H4zM16 9a4 4 0 010 6M18.5 6.5a7.5 7.5 0 010 11" /></svg>;
    case "spark":
      return <svg {...common}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /></svg>;
    case "bag":
      return <svg {...common}><rect x="5" y="7" width="14" height="13" rx="2" /><path d="M9 7V4h6v3" /></svg>;
    default:
      return null;
  }
}
