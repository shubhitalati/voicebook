import { describe, expect, it } from "vitest";
import { WHISPER_HINT, cleanTranscript, encodeWav, mixToMono, peakLevel } from "./audio";

describe("audio helpers", () => {
  it("writes a valid 16 kHz mono 16-bit WAV header and samples", () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000);
    const v = new DataView(wav);
    const str = (o: number, n: number) => String.fromCharCode(...new Uint8Array(wav, o, n));
    expect(str(0, 4)).toBe("RIFF");
    expect(str(8, 4)).toBe("WAVE");
    expect(v.getUint16(22, true)).toBe(1); // mono
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(8);
    expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual([0, 32767, -32768]);
  });

  it("mixes stereo to mono", () => {
    expect([...mixToMono([new Float32Array([1, 0]), new Float32Array([0, 1])])]).toEqual([0.5, 0.5]);
  });

  it("drops Whisper's non-speech markers", () => {
    expect(cleanTranscript("[BLANK_AUDIO]")).toBe("");
    expect(cleanTranscript(" (music) Delhi to Jaipur  ")).toBe("Delhi to Jaipur");
  });

  it("hints every city we serve, plus romanised Hinglish", () => {
    for (const c of ["Kochi", "Thiruvananthapuram", "Indore", "Manali", "Dubai"]) expect(WHISPER_HINT).toContain(c);
    expect(WHISPER_HINT).toMatch(/chahiye/);
  });
});

describe("silence", () => {
  it("treats Whisper's silence hallucinations as nothing heard", () => {
    for (const t of ["you", "You.", "Thank you.", "Thanks for watching!", "..."]) expect(cleanTranscript(t), t).toBe("");
    expect(cleanTranscript("Thank you, book the first one")).toBe("Thank you, book the first one");
    expect(cleanTranscript("Yes, you can book it")).toBe("Yes, you can book it");
  });
  it("measures the peak level", () => {
    expect(peakLevel(new Float32Array([0.001, -0.3, 0.1]))).toBeCloseTo(0.3);
  });
});
