// Speech to text: forwards a 16 kHz mono WAV from the browser to the local whisper.cpp
// server (npm run stt) and returns the transcript. Going through this route keeps the
// browser on one origin (no CORS) and lets the Whisper port change in one place.

import { NextResponse } from "next/server";
import { WHISPER_HINT, cleanTranscript } from "@/lib/audio";

export const runtime = "nodejs";

const WHISPER_URL = process.env.WHISPER_URL ?? "http://127.0.0.1:8178";
const MAX_BYTES = 10_000_000; // about 5 minutes of 16 kHz mono audio

const err = (status: number, error: string, message: string) => NextResponse.json({ ok: false, error, message }, { status });

/** Health check: lets the browser pick Whisper or its own speech recognition (online demo). */
export async function GET() {
  let online = false;
  try {
    online = (await fetch(WHISPER_URL, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    online = false;
  }
  return NextResponse.json({ ok: true, online });
}

export async function POST(req: Request) {
  const audio = await req.arrayBuffer();
  if (audio.byteLength < 1000) return err(400, "NO_AUDIO", "No audio was recorded.");
  if (audio.byteLength > MAX_BYTES) return err(413, "TOO_LONG", "That recording is too long. Keep it under 5 minutes.");
  const head = new TextDecoder().decode(audio.slice(0, 12));
  if (!head.startsWith("RIFF") || !head.endsWith("WAVE")) return err(415, "NOT_WAV", "Audio must be a WAV file.");

  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/wav" }), "clip.wav");
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  form.append("language", "auto");
  form.append("prompt", WHISPER_HINT);

  let res: Response;
  try {
    res = await fetch(`${WHISPER_URL}/inference`, { method: "POST", body: form, signal: AbortSignal.timeout(60_000) });
  } catch {
    return err(503, "STT_OFFLINE", "Voice input needs the local Whisper server, which isn't running here (the online demo has none). Please type your request instead.");
  }
  const raw = await res.text();
  if (!res.ok) {
    console.error("[stt] whisper error", res.status, raw.slice(0, 300));
    return err(502, "STT_ERROR", "Speech recognition failed. Try again, or type instead.");
  }
  // whisper.cpp leaves raw newlines inside JSON strings; turn control characters into spaces first.
  let json: { text?: string; detected_language?: string; language?: string };
  try {
    json = JSON.parse(raw.replace(/[\u0000-\u001f]+/g, " "));
  } catch {
    return err(502, "STT_ERROR", "Speech recognition returned something unreadable. Try again.");
  }
  return NextResponse.json({ ok: true, text: cleanTranscript(json.text ?? ""), language: json.detected_language ?? json.language ?? null });
}
