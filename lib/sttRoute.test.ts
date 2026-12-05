// Provider choice for /api/stt: local whisper.cpp vs Groq's hosted Whisper. fetch is mocked.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/stt/route";
import { encodeWav } from "./audio";

const GROQ = "api.groq.com";
const LOCAL = "127.0.0.1:8178";

/** A real 16 kHz mono WAV with a tone, big enough to pass the size check. */
function wavRequest(): Request {
  const samples = new Float32Array(16000).map((_, i) => 0.3 * Math.sin(i / 10));
  return new Request("http://localhost/api/stt", { method: "POST", headers: { "content-type": "audio/wav" }, body: encodeWav(samples, 16000) });
}

type Handler = (url: string) => Response | Promise<Response>;
let calls: string[] = [];

function mockFetch(handler: Handler) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push(url);
      return handler(url);
    }),
  );
}

const groqOk = () => new Response(JSON.stringify({ text: "Mumbai se Goa bus kal raat, do log.", language: "hindi", duration: 2.4 }), { status: 200 });
const localOk = () => new Response(JSON.stringify({ text: "Delhi to Jaipur", detected_language: "en" }), { status: 200 });
const offline = () => Promise.reject(new TypeError("fetch failed"));

const called = (host: string) => calls.some((u) => u.includes(host));

beforeEach(() => {
  calls = [];
  vi.stubEnv("GROQ_API_KEY", "test-key");
  vi.stubEnv("VERCEL", "");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("/api/stt provider choice", () => {
  it("STT_PROVIDER=groq uses Groq and never local Whisper", async () => {
    vi.stubEnv("STT_PROVIDER", "groq");
    mockFetch((u) => (u.includes(GROQ) ? groqOk() : localOk()));
    const res = await POST(wavRequest());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.text).toBe("Mumbai se Goa bus kal raat, do log.");
    expect(called(GROQ)).toBe(true);
    expect(called(LOCAL)).toBe(false);
  });

  it("STT_PROVIDER=local never calls Groq, even when local Whisper is offline", async () => {
    vi.stubEnv("STT_PROVIDER", "local");
    mockFetch((u) => (u.includes(GROQ) ? groqOk() : offline()));
    const res = await POST(wavRequest());
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("STT_OFFLINE");
    expect(called(GROQ)).toBe(false);
  });

  it("STT_PROVIDER=local uses local Whisper when it is up", async () => {
    vi.stubEnv("STT_PROVIDER", "local");
    mockFetch((u) => (u.includes(GROQ) ? groqOk() : localOk()));
    const json = await (await POST(wavRequest())).json();
    expect(json.text).toBe("Delhi to Jaipur");
    expect(called(GROQ)).toBe(false);
  });

  it("auto on Vercel goes straight to Groq", async () => {
    vi.stubEnv("STT_PROVIDER", "auto");
    vi.stubEnv("VERCEL", "1");
    mockFetch((u) => (u.includes(GROQ) ? groqOk() : localOk()));
    const res = await POST(wavRequest());
    expect(res.status).toBe(200);
    expect(called(GROQ)).toBe(true);
    expect(called(LOCAL)).toBe(false);
  });

  it("auto on the laptop prefers local Whisper", async () => {
    vi.stubEnv("STT_PROVIDER", "auto");
    mockFetch((u) => (u.includes(GROQ) ? groqOk() : localOk()));
    const json = await (await POST(wavRequest())).json();
    expect(json.text).toBe("Delhi to Jaipur");
    expect(called(GROQ)).toBe(false);
  });

  it("auto on the laptop falls back to Groq when local Whisper is offline", async () => {
    vi.stubEnv("STT_PROVIDER", "auto");
    mockFetch((u) => (u.includes(GROQ) ? groqOk() : offline()));
    const res = await POST(wavRequest());
    expect(res.status).toBe(200);
    expect((await res.json()).text).toBe("Mumbai se Goa bus kal raat, do log.");
    expect(calls[0]).toContain(LOCAL);
    expect(called(GROQ)).toBe(true);
  });

  it("a 429 from Groq returns STT_RATE_LIMIT", async () => {
    vi.stubEnv("STT_PROVIDER", "groq");
    mockFetch(() => new Response(JSON.stringify({ error: { message: "rate limit" } }), { status: 429 }));
    const res = await POST(wavRequest());
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("STT_RATE_LIMIT");
  });

  it("groq without an API key reports NO_API_KEY and the health check says offline", async () => {
    vi.stubEnv("STT_PROVIDER", "groq");
    vi.stubEnv("GROQ_API_KEY", "");
    mockFetch(() => groqOk());
    const res = await POST(wavRequest());
    expect((await res.json()).error).toBe("NO_API_KEY");
    expect(called(GROQ)).toBe(false);
    expect(await (await GET()).json()).toMatchObject({ online: false, engine: "groq" });
  });

  it("health check: auto on the laptop reports local, or Groq when local is offline", async () => {
    vi.stubEnv("STT_PROVIDER", "auto");
    mockFetch(() => localOk());
    expect(await (await GET()).json()).toMatchObject({ online: true, engine: "local" });
    mockFetch(() => offline());
    expect(await (await GET()).json()).toMatchObject({ online: true, engine: "groq" });
  });

  it("the hallucination filter still applies to Groq transcripts", async () => {
    vi.stubEnv("STT_PROVIDER", "groq");
    mockFetch(() => new Response(JSON.stringify({ text: " Thank you. ", duration: 1 }), { status: 200 }));
    expect((await (await POST(wavRequest())).json()).text).toBe("");
  });
});

describe("/api/stt language misdetection", () => {
  it("retries as English when Groq detects an unexpected language", async () => {
    vi.stubEnv("STT_PROVIDER", "groq");
    const bodies: FormData[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: unknown, init?: RequestInit) => {
      const form = init?.body as FormData;
      bodies.push(form);
      return form.get("language") === "en"
        ? new Response(JSON.stringify({ text: "Delhi to Indore.", language: "english", duration: 1.5 }), { status: 200 })
        : new Response(JSON.stringify({ text: "Degli due indori.", language: "italian", duration: 1.5 }), { status: 200 });
    }));
    const json = await (await POST(wavRequest())).json();
    expect(json.text).toBe("Delhi to Indore.");
    expect(bodies).toHaveLength(2);
  });

  it("keeps Hindi/English detections with a single call", async () => {
    vi.stubEnv("STT_PROVIDER", "groq");
    mockFetch(() => groqOk());
    await POST(wavRequest());
    expect(calls).toHaveLength(1);
  });
});
