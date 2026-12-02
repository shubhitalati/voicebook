import { describe, expect, it } from "vitest";
import { DEFAULT_VOICE, POCKET_VOICE_IDS, VOICES, fixWavHeader } from "./tts";

describe("voices", () => {
  it("offers alba, eve and jane, your voice and the browser voice; defaults to alba", () => {
    expect(POCKET_VOICE_IDS.slice(0, 3)).toEqual(["alba", "eve", "jane"]);
    expect(VOICES.map((v) => v.id)).toEqual(expect.arrayContaining(["me", "browser"]));
    expect(DEFAULT_VOICE).toBe("alba");
    expect(POCKET_VOICE_IDS).toHaveLength(21);
    expect(VOICES.find((v) => v.id === "peter_yearsley")?.label).toBe("Peter Yearsley");
  });
});

describe("fixWavHeader", () => {
  it("rewrites the placeholder sizes of a streamed WAV", () => {
    const n = 100;
    const buf = new ArrayBuffer(44 + n);
    const v = new DataView(buf);
    const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF"); v.setUint32(4, 0xffffffff, true); w(8, "WAVE");
    w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    w(36, "data"); v.setUint32(40, 0xffffffff, true);
    fixWavHeader(buf);
    expect(v.getUint32(4, true)).toBe(36 + n);
    expect(v.getUint32(40, true)).toBe(n);
  });
  it("leaves non-WAV data alone", () => {
    const buf = new TextEncoder().encode("not a wav file at all, just some text here....").buffer as ArrayBuffer;
    expect(new Uint8Array(fixWavHeader(buf))).toEqual(new Uint8Array(buf));
  });
});
