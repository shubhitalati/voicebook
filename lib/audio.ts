// Audio helpers for push-to-talk. The browser records with MediaRecorder (webm/opus),
// decodes it, and sends Whisper a 16 kHz mono 16-bit WAV, which whisper.cpp reads
// directly (so no ffmpeg is needed anywhere).

import { citiesFor } from "./data/places";

export const WHISPER_RATE = 16000;

/** Averages channels into one (mono). */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const out = new Float32Array(channels[0].length);
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length;
  return out;
}

/** Wraps mono float samples (-1..1) as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true); // PCM header size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}

/**
 * Hint sent with every clip. With language "auto", Whisper hears Hinglish as Hindi and writes
 * Devanagari; a short romanised example plus our place names keeps it in English letters and
 * spells cities and classes the way the tools expect.
 */
export const WHISPER_HINT = [
  "VoiceBook travel booking.",
  [...new Set([...citiesFor("train"), ...citiesFor("bus"), ...citiesFor("flight")])].join(", ") + ".",
  "3AC, 2AC, 1AC, sleeper, chair car, AC sleeper, non-AC seater, IndiGo, Air India.",
  "Mumbai se Goa bus chahiye, kal raat, do log. Haan, payment pe le chalo.",
].join(" ");

/**
 * Groq's hosted Whisper accepts a prompt of at most 224 tokens, so this keeps the same idea
 * (romanised Hinglish + place spellings) with only as many city names as fit in ~700 characters.
 */
export const GROQ_WHISPER_HINT = (() => {
  const head = "VoiceBook travel booking.";
  const tail = "3AC, 2AC, sleeper, AC sleeper, IndiGo. Mumbai se Goa bus chahiye, kal raat, do log. Haan, payment pe le chalo.";
  const cities = [...new Set([...citiesFor("train"), ...citiesFor("bus"), ...citiesFor("flight")])];
  const kept: string[] = [];
  for (const c of cities) {
    if ((head + tail + kept.join(", ") + c).length > 700) break;
    kept.push(c);
  }
  return [head, kept.join(", ") + ".", tail].join(" ");
})();

/** What Whisper "hears" in silence or a tap: well-known hallucinations, treated as nothing heard. */
const SILENCE_PHRASES = /^(you|thank you|thanks for watching|bye|subtitles by.*|\.+)$/i;

/** Removes Whisper's non-speech markers like [BLANK_AUDIO] or (music), and silence hallucinations. */
export function cleanTranscript(text: string): string {
  const t = cleanMarkers(text);
  const core = t.replace(/[.!?,]+$/, "").trim();
  return !core || SILENCE_PHRASES.test(core) ? "" : t;
}

/** Peak level of a clip (0..1). Under ~0.02 means nobody spoke. */
export function peakLevel(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return peak;
}

function cleanMarkers(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*(music|silence|blank|noise|inaudible)[^)]*\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}
