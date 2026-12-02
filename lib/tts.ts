// Text to speech with Pocket TTS (Kyutai), running locally: `uvx pocket-tts serve`.
// API (pocket_tts/main.py): POST /tts, multipart form with `text` and either
// `voice_url` (a built-in voice name such as "alba") or `voice_wav` (an uploaded voice
// sample, which needs the voice-cloning model). It streams back audio/wav.

export interface VoiceOption {
  id: string;
  label: string;
  kind: "pocket" | "custom" | "browser";
}

/** Every built-in English voice in Pocket TTS 4.0.1 (pocket_tts/utils/utils.py), alba, eve, jane first. */
const ENGLISH_VOICES = [
  "alba", "eve", "jane",
  "anna", "azelma", "bill_boerst", "caro_davy", "charles", "cosette", "eponine", "fantine",
  "george", "javert", "jean", "marius", "mary", "michael", "paul", "peter_yearsley", "stuart_bell", "vera",
];

const label = (id: string) => id.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

export const VOICES: VoiceOption[] = [
  ...ENGLISH_VOICES.map((id) => ({ id, label: label(id), kind: "pocket" as const })),
  { id: "me", label: "My voice (voices/me.wav)", kind: "custom" },
  { id: "browser", label: "Browser voice (no Pocket TTS)", kind: "browser" },
];

export const DEFAULT_VOICE = "alba";
export const POCKET_VOICE_IDS = VOICES.filter((v) => v.kind === "pocket").map((v) => v.id);
export const MAX_TTS_CHARS = 600;

/**
 * Streamed WAV files are written before their length is known, so the RIFF and data sizes
 * in the header are placeholders. Browsers refuse such files; rewrite the sizes from the
 * real length.
 */
export function fixWavHeader(buf: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(buf);
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (buf.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return buf;
  v.setUint32(4, buf.byteLength - 8, true);
  // Walk the chunks to find "data"; its payload runs to the end of the file.
  let o = 12;
  while (o + 8 <= buf.byteLength) {
    const id = tag(o);
    if (id === "data") {
      v.setUint32(o + 4, buf.byteLength - o - 8, true);
      break;
    }
    const size = v.getUint32(o + 4, true);
    if (size > buf.byteLength) break; // a placeholder size on a non-data chunk: give up safely
    o += 8 + size + (size % 2);
  }
  return buf;
}
