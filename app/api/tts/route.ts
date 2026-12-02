// Text to speech: forwards one sentence to the local Pocket TTS server and returns WAV audio.
// GET reports whether Pocket TTS is running and whether voices/me.wav exists.
// Only voices from our own list are accepted, so the TTS server is never asked to fetch a URL.

import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { MAX_TTS_CHARS, POCKET_VOICE_IDS, fixWavHeader } from "@/lib/tts";

export const runtime = "nodejs";

const TTS_URL = process.env.TTS_URL ?? "http://127.0.0.1:8179";
const MY_VOICE = path.join(process.cwd(), "voices", "me.wav");

const err = (status: number, error: string, message: string) => NextResponse.json({ ok: false, error, message }, { status });

async function exists(p: string) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

export async function GET() {
  let online = false;
  try {
    online = (await fetch(`${TTS_URL}/health`, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    online = false;
  }
  return NextResponse.json({ ok: true, online, customVoice: await exists(MY_VOICE) });
}

export async function POST(req: Request) {
  let body: { text?: unknown; voice?: unknown };
  try {
    body = await req.json();
  } catch {
    return err(400, "BAD_JSON", "Body must be JSON.");
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const voice = typeof body.voice === "string" ? body.voice : "alba";
  if (!text) return err(400, "NO_TEXT", "Nothing to say.");
  if (text.length > MAX_TTS_CHARS) return err(413, "TOO_LONG", "Send one sentence at a time.");

  const form = new FormData();
  form.append("text", text);
  if (voice === "me") {
    if (!(await exists(MY_VOICE))) return err(404, "NO_CUSTOM_VOICE", "Add a recording of your voice at voices/me.wav to use it.");
    form.append("voice_wav", new Blob([await readFile(MY_VOICE)], { type: "audio/wav" }), "me.wav");
  } else if (POCKET_VOICE_IDS.includes(voice)) {
    form.append("voice_url", voice);
  } else {
    return err(400, "BAD_VOICE", "Unknown voice.");
  }

  let res: Response;
  try {
    res = await fetch(`${TTS_URL}/tts`, { method: "POST", body: form, signal: AbortSignal.timeout(60_000) });
  } catch {
    return err(503, "TTS_OFFLINE", "Pocket TTS isn't running, so the browser voice is used. Start everything with `npm run dev`.");
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (/voice cloning/i.test(detail))
      return err(501, "NO_VOICE_CLONING", "Your own voice needs Pocket TTS's voice-cloning model (free Hugging Face access). See README: Local voice setup.");
    console.error("[tts] pocket-tts error", res.status, detail.slice(0, 300));
    return err(502, "TTS_ERROR", "Pocket TTS could not speak that.");
  }
  const audio = fixWavHeader(await res.arrayBuffer());
  return new Response(audio, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
}
