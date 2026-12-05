// Speech to text: takes a 16 kHz mono WAV from the browser and returns the transcript.
// Two engines:
//   - local: the whisper.cpp server on this laptop (npm run stt, large-v3-turbo), free and private
//   - groq:  Groq's hosted Whisper API (large-v3), so voice also works on the deployed site
// STT_PROVIDER picks one: "local", "groq" or "auto" (default). Auto uses Groq when deployed
// (VERCEL is set) and local Whisper on the laptop, falling back to Groq if local is offline.
// Going through this route keeps the browser on one origin and the API key on the server.

import { NextResponse } from "next/server";
import { WHISPER_HINT, GROQ_WHISPER_HINT, cleanTranscript } from "@/lib/audio";

export const runtime = "nodejs";

const WHISPER_URL = process.env.WHISPER_URL ?? "http://127.0.0.1:8178";
const GROQ_STT_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
// Full large-v3, not turbo: in tests turbo heard "Mumbai se Goa" as "Mumbi se ga", which sent the agent to the wrong city.
const GROQ_STT_MODEL = process.env.GROQ_STT_MODEL ?? "whisper-large-v3";
const MAX_BYTES = 10_000_000; // about 5 minutes of 16 kHz mono audio; Groq's free tier allows 25 MB

type Provider = "local" | "groq" | "auto";

const err = (status: number, error: string, message: string) => NextResponse.json({ ok: false, error, message }, { status });

function provider(): Provider {
  const p = (process.env.STT_PROVIDER ?? "auto").toLowerCase();
  return p === "local" || p === "groq" ? p : "auto";
}

const hasGroq = () => Boolean(process.env.GROQ_API_KEY);
/** In auto mode on the deployed site there is no local Whisper, so go straight to Groq. */
const preferGroq = () => provider() === "groq" || (provider() === "auto" && Boolean(process.env.VERCEL) && hasGroq());

async function localOnline(): Promise<boolean> {
  try {
    return (await fetch(WHISPER_URL, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

/** Health check: lets the browser pick Whisper (local or Groq) or its own speech recognition. */
export async function GET() {
  const p = provider();
  if (p === "groq") return NextResponse.json({ ok: true, online: hasGroq(), engine: "groq" });
  if (preferGroq()) return NextResponse.json({ ok: true, online: true, engine: "groq" });
  const local = await localOnline();
  if (local) return NextResponse.json({ ok: true, online: true, engine: "local" });
  const fallback = p === "auto" && hasGroq();
  return NextResponse.json({ ok: true, online: fallback, engine: fallback ? "groq" : null });
}

type Result = { ok: true; text: string; language: string | null } | { ok: false; status: number; error: string; message: string };

async function transcribeLocal(audio: ArrayBuffer): Promise<Result | "offline"> {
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
    return "offline";
  }
  const raw = await res.text();
  if (!res.ok) {
    console.error("[stt] whisper error", res.status, raw.slice(0, 300));
    return { ok: false, status: 502, error: "STT_ERROR", message: "Speech recognition failed. Try again, or type instead." };
  }
  // whisper.cpp leaves raw newlines inside JSON strings; turn control characters into spaces first.
  let json: { text?: string; detected_language?: string; language?: string };
  try {
    json = JSON.parse(raw.replace(/[\u0000-\u001f]+/g, " "));
  } catch {
    return { ok: false, status: 502, error: "STT_ERROR", message: "Speech recognition returned something unreadable. Try again." };
  }
  return { ok: true, text: cleanTranscript(json.text ?? ""), language: json.detected_language ?? json.language ?? null };
}

/** Languages a user of an Indian travel app actually speaks; anything else is a misdetection. */
const EXPECTED_LANGS = /^(en|english|hi|hindi|ur|urdu|pa|punjabi|mr|marathi|gu|gujarati|bn|bengali|ta|tamil|te|telugu|kn|kannada|ml|malayalam)$/i;

async function transcribeGroq(audio: ArrayBuffer): Promise<Result> {
  const key = process.env.GROQ_API_KEY;
  if (!key) return { ok: false, status: 503, error: "NO_API_KEY", message: "Voice input needs GROQ_API_KEY on the server. Please type your request instead." };

  // First try without "language": Groq detects it, and the romanised hint keeps Hinglish in English letters.
  const first = await groqRequest(audio, key);
  // Short clips are sometimes detected as another language ("Delhi to Indore" -> Italian "Degli due indori").
  // Then ask again with English forced; that call is only made in this case.
  if (first.ok && first.language && !EXPECTED_LANGS.test(first.language)) {
    console.log(`[stt] groq detected "${first.language}", retrying as English`);
    const again = await groqRequest(audio, key, "en");
    if (again.ok) return again;
  }
  return first;
}

async function groqRequest(audio: ArrayBuffer, key: string, language?: string): Promise<Result> {
  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/wav" }), "clip.wav");
  form.append("model", GROQ_STT_MODEL);
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  form.append("prompt", GROQ_WHISPER_HINT);
  if (language) form.append("language", language);

  let res: Response;
  try {
    res = await fetch(GROQ_STT_URL, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(30_000) });
  } catch {
    return { ok: false, status: 503, error: "STT_OFFLINE", message: "Couldn't reach the speech service. Check your internet, or type instead." };
  }
  const raw = await res.text();
  if (res.status === 429) return { ok: false, status: 429, error: "STT_RATE_LIMIT", message: "Voice limit reached for now (free tier). Wait a minute, or type instead." };
  if (res.status === 401) return { ok: false, status: 502, error: "BAD_KEY", message: "The speech service rejected the API key. Check GROQ_API_KEY." };
  if (!res.ok) {
    console.error("[stt] groq error", res.status, raw.slice(0, 300));
    return { ok: false, status: 502, error: "STT_ERROR", message: "Speech recognition failed. Try again, or type instead." };
  }
  let json: { text?: string; language?: string; duration?: number };
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, status: 502, error: "STT_ERROR", message: "Speech recognition returned something unreadable. Try again." };
  }
  // Groq bills at least 10 s per request; log the real length so cost can be estimated.
  if (typeof json.duration === "number") console.log(`[stt] groq ${json.duration.toFixed(1)}s of audio`);
  return { ok: true, text: cleanTranscript(json.text ?? ""), language: json.language ?? null };
}

export async function POST(req: Request) {
  const audio = await req.arrayBuffer();
  if (audio.byteLength < 1000) return err(400, "NO_AUDIO", "No audio was recorded.");
  if (audio.byteLength > MAX_BYTES) return err(413, "TOO_LONG", "That recording is too long. Keep it under 5 minutes.");
  const head = new TextDecoder().decode(audio.slice(0, 12));
  if (!head.startsWith("RIFF") || !head.endsWith("WAVE")) return err(415, "NOT_WAV", "Audio must be a WAV file.");

  let result: Result | "offline";
  if (preferGroq()) {
    result = await transcribeGroq(audio);
  } else {
    result = await transcribeLocal(audio);
    if (result === "offline") {
      if (provider() === "auto" && hasGroq()) result = await transcribeGroq(audio);
      else return err(503, "STT_OFFLINE", "Voice input needs the local Whisper server, which isn't running here. Please type your request instead.");
    }
  }
  if (!result.ok) return err(result.status, result.error, result.message);
  return NextResponse.json({ ok: true, text: result.text, language: result.language });
}
