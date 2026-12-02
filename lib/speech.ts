// Helpers for the free browser voice (Web Speech API). Pure functions live here so they
// can be unit-tested; the browser wiring is in components/voice.tsx.

const CLASS_WORDS: Record<string, string> = {
  SL: "sleeper",
  "3A": "third AC",
  "2A": "second AC",
  "1A": "first AC",
  CC: "chair car",
  "3AC": "third AC",
  "2AC": "second AC",
  "1AC": "first AC",
};

/**
 * Turns an on-screen reply into something that sounds right when read aloud:
 * no markdown or list numbers, rupees spoken, station codes dropped, railway jargon expanded.
 */
export function cleanForSpeech(text: string): string {
  return (
    text
      // markdown
      .replace(/\*\*|__|`+/g, "")
      .replace(/^\s{0,3}#+\s*/gm, "")
      .replace(/^\s*[-*•]\s+/gm, "")
      .replace(/^\s*\d+[.)]\s+/gm, "")
      // money
      .replace(/(?:₹|Rs\.?|INR)\s?([\d,]+)/g, "$1 rupees")
      // codes in brackets after a place: "Delhi (NZM)" -> "Delhi"
      .replace(/\s*\(([A-Z]{2,4})\)/g, "")
      // day offsets: "04:30 (+2 days)" / "(+1)"
      .replace(/\s*\(\+\s?(\d)\s?days?\)|\s*\(\+(\d)\)/g, (_, a, b) => `, ${(a ?? b) === "1" ? "next day" : `${a ?? b} days later`}`)
      // railway jargon
      .replace(/\bWL\s?(\d+)/g, "waitlist $1")
      .replace(/\bRAC\s?(\d+)/g, "R A C $1")
      .replace(/\bAVAILABLE\s?(\d+)/g, "$1 available")
      .replace(/\b(SL|3AC|2AC|1AC|3A|2A|1A|CC)\b/g, (m) => CLASS_WORDS[m] ?? m)
      // tidy
      .replace(/[–—]/g, ", ")
      .replace(/\s*\n+\s*/g, ". ")
      .replace(/\.\s*\./g, ".")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.?!])/g, "$1")
      .replace(/,\s*,/g, ",")
      .trim()
  );
}

/**
 * Splits text into short chunks for speechSynthesis. Chrome stops speaking long
 * utterances after about 15 seconds, so each sentence is queued separately.
 */
export function speechChunks(text: string, max = 180): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const out: string[] = [];
  for (const s of sentences) {
    if (s.length <= max) {
      out.push(s);
      continue;
    }
    let rest = s;
    while (rest.length > max) {
      const cut = rest.lastIndexOf(",", max) > 40 ? rest.lastIndexOf(",", max) + 1 : rest.lastIndexOf(" ", max);
      out.push(rest.slice(0, cut > 0 ? cut : max).trim());
      rest = rest.slice(cut > 0 ? cut : max).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

export interface VoiceSupport {
  recorder: boolean; // can record from the microphone (push-to-talk)
  synthesis: boolean; // browser can speak (fallback when Pocket TTS is off)
}

export function voiceSupport(w: Window | undefined = typeof window === "undefined" ? undefined : window): VoiceSupport {
  if (!w) return { recorder: false, synthesis: false };
  return {
    recorder: Boolean(w.navigator.mediaDevices?.getUserMedia) && "MediaRecorder" in w,
    synthesis: "speechSynthesis" in w,
  };
}
