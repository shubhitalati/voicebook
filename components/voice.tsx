"use client";

// Talks to the VoiceBook agent (/api/agent: Groq, Gemini fallback) by text, and in step 2
// by voice. Tool calls run here against the same session store the screens use, so the
// agent and taps share one path and one set of guardrails. Every conversation is saved
// to /logs/.

import { useEffect, useSyncExternalStore } from "react";
import { FIRST_MESSAGE, type ChatMessage } from "@/lib/agentConfig";
import { httpAgent, runTurn } from "@/lib/agentLoop";
import type { ToolLogEntry } from "@/lib/session";
import { buildSessionLog, newLocalSessionId, type Channel } from "@/lib/sessionLog";
import { cleanForSpeech, speechChunks, voiceSupport, type VoiceSupport } from "@/lib/speech";
import { WHISPER_RATE, encodeWav, peakLevel } from "@/lib/audio";
import { DEFAULT_VOICE, VOICES } from "@/lib/tts";
import { store, toast } from "./session";

// ---- conversation + transcript state (outside React so any screen can read it) ----

/** "text" = a typed chat is open and waiting for the user. */
export type MicState = "idle" | "connecting" | "listening" | "transcribing" | "thinking" | "speaking" | "text";

export interface TranscriptLine {
  id: number;
  role: "user" | "agent" | "event";
  text: string;
  at: string;
}

interface VoiceState {
  mic: MicState;
  channel: Channel | null;
  transcript: TranscriptLine[];
  lastAgentLine: string | null;
  error: string | null;
  lastLogFile: string | null;
  provider: string | null;
  partial: string | null; // live captions (browser speech recognition)
  support: VoiceSupport;
  ttsVoice: string; // chosen voice id (lib/tts VOICES)
  tts: { online: boolean | null; customVoice: boolean }; // Pocket TTS status, from GET /api/tts
  speakingWith: string | null; // what actually spoke the last reply: a voice id or "browser"
}

const VOICE_KEY = "voicebook.voice";

function loadVoiceChoice(): string {
  try {
    const v = typeof window === "undefined" ? null : window.localStorage.getItem(VOICE_KEY);
    return v && VOICES.some((x) => x.id === v) ? v : DEFAULT_VOICE;
  } catch {
    return DEFAULT_VOICE;
  }
}

let state: VoiceState = {
  mic: "idle",
  channel: null,
  transcript: [],
  lastAgentLine: null,
  error: null,
  lastLogFile: null,
  provider: null,
  partial: null,
  support: voiceSupport(),
  ttsVoice: loadVoiceChoice(),
  tts: { online: null, customVoice: false },
  speakingWith: null,
};
const listeners = new Set<() => void>();
let lineId = 1;

function setVoice(patch: Partial<VoiceState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function addLine(role: TranscriptLine["role"], text: string) {
  const line = { id: lineId++, role, text, at: new Date().toISOString() };
  setVoice({
    transcript: [...state.transcript, line],
    ...(role === "agent" ? { lastAgentLine: text } : {}),
  });
}

export function useVoice() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
    () => state,
  );
}

// ---- what the agent should hear about taps ----

/** One-line description of a screen action, passed to the agent with the next message. */
export function describeUiEvent(e: ToolLogEntry): string | null {
  const r = e.result as { ok?: boolean; error?: string; message?: string };
  const a = (e.args ?? {}) as Record<string, unknown>;
  if (e.tool === "passport_form_saved")
    return `The user saved a passport on screen for traveller ${a.traveller_id}; status now ${(r as { status?: string }).status}. Call check_documents again before continuing.`;
  if (e.tool === "payment_completed") return `The user paid on screen. Booking confirmed: ${JSON.stringify(e.result)}.`;
  if (r?.ok === false) return null; // the screen already showed the error
  const brief = JSON.stringify(a);
  return `The user tapped on screen: ${e.tool}(${brief.length > 300 ? brief.slice(0, 300) + "…" : brief}). Current screen: ${store.get().screen}.`;
}

// ---- the conversation ----

interface Conversation {
  id: string;
  channel: Channel;
  startedAt: string;
  endedAt: string | null;
  logStart: number; // index into store.log where this conversation began
  firstLineId: number; // first transcript line of this conversation
  history: ChatMessage[];
  screenUpdates: string[]; // taps since the user's last message
  model: string;
}

let convo: Conversation | null = null;
let busy = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const ask = httpAgent("");

function begin(channel: Channel) {
  convo = {
    id: newLocalSessionId(channel),
    channel,
    startedAt: new Date().toISOString(),
    endedAt: null,
    logStart: store.get().log.length,
    firstLineId: lineId,
    history: [{ role: "assistant", content: FIRST_MESSAGE }],
    screenUpdates: [],
    model: "",
  };
  setVoice({ channel, error: null });
  addLine("agent", FIRST_MESSAGE);
}

async function saveLog(c: Conversation) {
  const body = buildSessionLog({
    sessionId: c.id,
    conversationId: c.id,
    agentId: c.model || "groq",
    channel: c.channel,
    source: "app",
    startedAt: c.startedAt,
    endedAt: c.endedAt,
    transcript: state.transcript.filter((l) => l.id >= c.firstLineId).map(({ role, text, at }) => ({ role, text, at })),
    state: store.get(),
    logStart: c.logStart,
  });
  try {
    const res = await fetch("/api/logs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json();
    if (json.ok) setVoice({ lastLogFile: json.file });
  } catch {
    // Logging must never break the conversation.
  }
}

/** Debounced save while chatting; immediate when the conversation ends. */
function scheduleSave(now = false) {
  const c = convo;
  if (!c) return;
  if (saveTimer) clearTimeout(saveTimer);
  if (now) void saveLog(c);
  else saveTimer = setTimeout(() => void saveLog(c), 1500);
}

/** Sends one user message through the agent loop, shows the reply, and returns it. */
async function send(text: string, channel: Channel): Promise<string | null> {
  if (busy) {
    toast("VoiceBook is still replying. One moment.", "info");
    return null;
  }
  if (!convo) begin(channel);
  const c = convo!;
  addLine("user", text);
  busy = true;
  setVoice({ mic: "thinking" });

  // Taps since the last message go first, so the agent continues from the current screen.
  const history: ChatMessage[] = [...c.history];
  if (c.screenUpdates.length) {
    history.push({ role: "user", content: `(Screen update, not typed by the user) ${c.screenUpdates.join(" ")}` });
    c.screenUpdates = [];
  }

  const res = await runTurn({ history, userText: text, store, ask });
  busy = false;
  if (convo !== c) return null; // conversation was ended meanwhile
  if (!res.ok) {
    stopSpeaking();
    setVoice({ mic: "text", error: res.error ?? "Agent error" });
    addLine("event", res.error ?? "Agent error");
    toast(res.error ?? "The agent could not reply.");
    return null;
  }
  c.history = res.messages;
  if (res.provider) {
    c.model = res.provider;
    setVoice({ provider: res.provider });
  }
  addLine("agent", res.reply ?? "");
  setVoice({ mic: state.channel === "voice" ? "thinking" : "text" });
  scheduleSave();
  return res.reply;
}

// ---- voice: hold-to-talk recording -> local Whisper (/api/stt) -> agent -> spoken reply ----

const voiceOn = () => state.channel === "voice";
let recorder: MediaRecorder | null = null;
let recStream: MediaStream | null = null;
let recStartedAt = 0;
let pressing = false;
let speakToken = 0; // bumping this stops whatever is being spoken

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang === "en-IN" && /Google/.test(v.name)) ??
    voices.find((v) => v.lang === "en-IN") ??
    voices.find((v) => v.lang === "en-GB") ??
    voices.find((v) => v.lang.startsWith("en"))
  );
}

let currentAudio: HTMLAudioElement | null = null;
const toldOnce = new Set<string>(); // fallback notices are shown once per session
let customVoiceBroken = false; // "me" failed (no file / no cloning access): use alba for the session

function stopSpeaking() {
  speakToken++;
  if (state.support.synthesis) window.speechSynthesis.cancel();
  currentAudio?.pause();
  currentAudio = null;
}

function tellOnce(code: string, message: string) {
  if (toldOnce.has(code)) return;
  toldOnce.add(code);
  toast(message, "info");
}

/** Browser voice: sentence by sentence (Chrome cuts off long utterances). */
function browserSpeak(chunks: string[], token: number): Promise<void> {
  if (!state.support.synthesis || !chunks.length) return Promise.resolve();
  const synth = window.speechSynthesis;
  synth.cancel();
  setVoice({ speakingWith: "browser" });
  const v = pickVoice();
  return new Promise((resolve) => {
    let i = 0;
    const next = () => {
      if (token !== speakToken || i >= chunks.length) return resolve();
      const u = new SpeechSynthesisUtterance(chunks[i++]);
      u.lang = "en-IN";
      if (v) u.voice = v;
      u.rate = 1.05;
      u.onend = next;
      u.onerror = next;
      synth.speak(u);
    };
    next();
  });
}

type TtsResult = Blob | { error: string; message: string };

/** One sentence from Pocket TTS, via /api/tts. */
async function fetchTts(text: string, voice: string): Promise<TtsResult> {
  try {
    const res = await fetch("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, voice }) });
    if (res.ok) return await res.blob();
    const j = await res.json().catch(() => ({}));
    return { error: j.error ?? `HTTP_${res.status}`, message: j.message ?? "Pocket TTS failed." };
  } catch {
    return { error: "TTS_OFFLINE", message: "Pocket TTS isn't reachable, so the browser voice is used." };
  }
}

function playBlob(blob: Blob, token: number): Promise<void> {
  if (token !== speakToken) return Promise.resolve();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  currentAudio = audio;
  return new Promise<void>((resolve) => {
    const done = () => {
      URL.revokeObjectURL(url);
      if (currentAudio === audio) currentAudio = null;
      resolve();
    };
    audio.onended = done;
    audio.onerror = done;
    audio.onpause = done; // stopSpeaking() pauses
    audio.play().catch(done);
  });
}

/**
 * Speaks a reply with the chosen voice. Pocket TTS works sentence by sentence and fetches
 * the next sentence while the current one plays, so speech starts quickly. Falls back to
 * alba (if your own voice isn't available) or to the browser voice (if Pocket TTS is down).
 */
async function speak(text: string): Promise<void> {
  if (!text) return;
  stopSpeaking();
  const token = speakToken;
  const chunks = speechChunks(cleanForSpeech(text));
  if (!chunks.length) return;
  setVoice({ mic: "speaking" });
  let voice = state.ttsVoice === "me" && customVoiceBroken ? DEFAULT_VOICE : state.ttsVoice;
  // No Pocket TTS server (e.g. the live site): don't spend a round trip finding out on every reply.
  if (voice === "browser" || state.tts.online === false) return browserSpeak(chunks, token);

  let pending: Promise<TtsResult> = fetchTts(chunks[0], voice);
  for (let i = 0; i < chunks.length; i++) {
    let res = await pending;
    if (token !== speakToken) return;
    if (!(res instanceof Blob) && voice === "me" && (res.error === "NO_CUSTOM_VOICE" || res.error === "NO_VOICE_CLONING")) {
      customVoiceBroken = true;
      tellOnce(res.error, `${res.message} Using Alba for now.`);
      voice = DEFAULT_VOICE;
      res = await fetchTts(chunks[i], voice);
      if (token !== speakToken) return;
    }
    if (!(res instanceof Blob)) {
      tellOnce(res.error, res.message);
      setVoice({ tts: { ...state.tts, online: res.error === "TTS_OFFLINE" ? false : state.tts.online } });
      return browserSpeak(chunks.slice(i), token);
    }
    if (i + 1 < chunks.length) pending = fetchTts(chunks[i + 1], voice);
    setVoice({ speakingWith: voice });
    await playBlob(res, token);
    if (token !== speakToken) return;
  }
}

/** Asks /api/tts whether Pocket TTS is up and voices/me.wav exists. */
export async function refreshTtsStatus() {
  try {
    const j = await (await fetch("/api/tts")).json();
    setVoice({ tts: { online: Boolean(j.online), customVoice: Boolean(j.customVoice) } });
    if (j.customVoice) customVoiceBroken = false;
  } catch {
    setVoice({ tts: { online: false, customVoice: false } });
  }
}

export function setTtsVoice(id: string) {
  if (!VOICES.some((v) => v.id === id)) return;
  customVoiceBroken = false;
  toldOnce.delete("NO_CUSTOM_VOICE");
  toldOnce.delete("NO_VOICE_CLONING");
  setVoice({ ttsVoice: id });
  try {
    window.localStorage.setItem(VOICE_KEY, id);
  } catch {
    // private mode etc.: the choice just won't be remembered
  }
}

/**
 * Opening the mic takes a moment, which used to cut off the first word. After the first
 * press the mic stays open for a minute (the browser shows the mic icon), so the next
 * press records instantly; then it is released.
 */
const MIC_KEEPALIVE_MS = 60_000;
let micIdleTimer: ReturnType<typeof setTimeout> | null = null;

function releaseMic() {
  if (micIdleTimer) clearTimeout(micIdleTimer);
  micIdleTimer = null;
  recStream?.getTracks().forEach((t) => t.stop());
  recStream = null;
}

function releaseMicLater() {
  if (micIdleTimer) clearTimeout(micIdleTimer);
  micIdleTimer = setTimeout(releaseMic, MIC_KEEPALIVE_MS);
}

async function openMic(): Promise<MediaStream> {
  if (micIdleTimer) clearTimeout(micIdleTimer);
  if (recStream && recStream.getAudioTracks().some((t) => t.readyState === "live")) return recStream;
  recStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  return recStream;
}

class SilentClip extends Error {}

/** Decodes a recording (webm/opus, mp4, wav...) and re-encodes it as 16 kHz mono WAV for Whisper. */
export async function blobToWav16k(blob: Blob): Promise<ArrayBuffer> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * WHISPER_RATE), WHISPER_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded; // a 1-channel context mixes stereo down to mono
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);
    if (peakLevel(samples) < 0.02) throw new SilentClip();
    return encodeWav(samples, WHISPER_RATE);
  } finally {
    void ctx.close();
  }
}

/** Sends a recording to local Whisper. Returns the text, "" if nothing was heard, or null on error (already shown). */
async function transcribe(blob: Blob): Promise<string | null> {
  try {
    const wav = await blobToWav16k(blob);
    const res = await fetch("/api/stt", { method: "POST", headers: { "content-type": "audio/wav" }, body: wav });
    const json = await res.json();
    if (!json.ok) {
      if (json.error === "STT_OFFLINE" && recognitionCtor()) {
        sttMode = "browser";
        toast("Local Whisper isn't running, so I'll use the browser's speech recognition. Hold the mic and try again.", "info");
        return null;
      }
      toast(json.message ?? "Speech recognition failed. Type instead.");
      return null;
    }
    return String(json.text ?? "").trim();
  } catch (e) {
    if (e instanceof SilentClip) return ""; // nobody spoke: don't send silence to Whisper
    toast("Couldn't read that recording. Try again, or type instead.");
    return null;
  }
}

// ---- browser speech recognition: used when local Whisper isn't reachable (e.g. the Vercel demo) ----

type SttMode = "whisper" | "browser" | "none";
let sttMode: SttMode | null = null;

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Whisper when the local server is up; otherwise the browser's own recognition (Chrome, Edge, Safari). */
async function pickSttMode(): Promise<SttMode> {
  if (sttMode) return sttMode;
  let whisper = false;
  try {
    whisper = Boolean((await (await fetch("/api/stt")).json()).online);
  } catch {
    whisper = false;
  }
  sttMode = whisper ? "whisper" : recognitionCtor() ? "browser" : "none";
  return sttMode;
}

let recognition: RecognitionLike | null = null;

function startBrowserRecognition() {
  const Ctor = recognitionCtor()!;
  const rec = new Ctor();
  rec.lang = "en-IN"; // Indian English; also catches romanised Hinglish reasonably well
  rec.continuous = true;
  rec.interimResults = true;
  let finalText = "";
  let failed = false;
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript + " ";
      else interim += r[0].transcript;
    }
    setVoice({ partial: (finalText + interim).trim() || null });
  };
  rec.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    failed = true;
    toast(
      e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "The microphone is blocked. Allow it from the address bar, or type instead."
        : "Speech recognition failed. Try again, or type instead.",
    );
  };
  rec.onend = () => {
    recognition = null;
    const text = finalText.trim() || (state.partial ?? "").trim();
    setVoice({ partial: null });
    const ms = Date.now() - recStartedAt;
    if (failed) {
      setVoice({ mic: convo ? "text" : "idle" });
      return;
    }
    if (ms < 400) {
      setVoice({ mic: convo ? "text" : "idle" });
      toast("Hold the mic while you speak, then let go.", "info");
      return;
    }
    if (!text) {
      setVoice({ mic: convo ? "text" : "idle" });
      toast("I didn't catch that. Hold the mic and try again, or type.", "info");
      return;
    }
    void (async () => {
      const reply = await send(text, "voice");
      if (reply) await speak(reply);
      setVoice({ mic: convo ? "text" : "idle" });
    })();
  };
  recognition = rec;
  rec.start();
  recStartedAt = Date.now();
  if (!convo) begin("voice");
  setVoice({ channel: "voice", mic: "listening", partial: null });
}

/** After release: transcribe, send to the agent, speak the reply. */
async function handleRecording(blob: Blob, ms: number) {
  if (ms < 400) {
    setVoice({ mic: convo ? "text" : "idle" });
    toast("Hold the mic while you speak, then let go.", "info");
    return;
  }
  setVoice({ mic: "transcribing" });
  const text = await transcribe(blob);
  if (!text) {
    setVoice({ mic: convo ? "text" : "idle" });
    if (text === "") toast("I didn't catch that. Hold the mic and try again, or type.", "info");
    return;
  }
  const reply = await send(text, "voice");
  if (reply) await speak(reply);
  setVoice({ mic: convo ? "text" : "idle" });
}

/** Mic pressed: stop any speech and start recording. */
async function pressStart() {
  if (pressing || recorder || recognition) return;
  if (busy || state.mic === "transcribing") {
    toast("VoiceBook is still replying. One moment.", "info");
    return;
  }
  stopSpeaking();
  pressing = true;
  const mode = await pickSttMode();
  if (!pressing) return; // released while checking
  if (mode === "browser") {
    if (recognition) return;
    try {
      startBrowserRecognition();
    } catch {
      pressing = false;
      toast("Speech recognition couldn't start. Try again, or type instead.");
    }
    return;
  }
  pressing = false;
  if (mode === "none") {
    toast("Voice input needs Chrome, Edge or Safari here. Please type instead.");
    return;
  }
  const sup = voiceSupport();
  setVoice({ support: sup });
  if (!sup.recorder) {
    toast("This browser can't record audio. Type instead.");
    return;
  }
  pressing = true;
  let stream: MediaStream;
  try {
    stream = await openMic();
  } catch {
    pressing = false;
    toast("The microphone is blocked or missing. Allow it from the address bar, or type instead.");
    return;
  }
  if (!pressing) {
    releaseMicLater(); // let go before the mic opened
    return;
  }
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(stream);
  recorder = rec;
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  rec.onstop = () => {
    recorder = null;
    releaseMicLater();
    void handleRecording(new Blob(chunks, { type: rec.mimeType }), Date.now() - recStartedAt);
  };
  rec.start();
  recStartedAt = Date.now();
  if (!convo) begin("voice");
  setVoice({ channel: "voice", mic: "listening" });
}

/** Mic released (or the pointer left it): stop recording; the clip is sent in onstop. */
function pressEnd() {
  if (!pressing) return;
  pressing = false;
  if (recognition) {
    // let the last words arrive before stopping
    const rec = recognition;
    setTimeout(() => rec.stop(), 300);
    return;
  }
  if (recorder?.state === "recording") recorder.stop();
}

/** Controls used by the screens. */
export const voice = {
  pressStart,
  pressEnd,
  /** Ends the conversation and saves the log. */
  stop: () => {
    stopSpeaking();
    pressing = false;
    if (recorder?.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
    }
    recorder = null;
    if (recognition) {
      recognition.onend = null;
      recognition.abort();
      recognition = null;
      setVoice({ partial: null });
    }
    releaseMic();
    if (!convo) return;
    convo.endedAt = new Date().toISOString();
    addLine("event", "Conversation ended");
    scheduleSave(true);
    convo = null;
    busy = false;
    setVoice({ mic: "idle", channel: null });
  },
  sendText: async (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    stopSpeaking();
    const spoken = voiceOn(); // typed during a voice conversation: answer aloud too
    const reply = await send(text, convo?.channel ?? "text");
    if (spoken && reply) await speak(reply);
    if (spoken) setVoice({ mic: "text" });
  },
  /** Settings: say a short sample in the chosen voice. */
  preview: () => speak("Hi Shubhi! I'm VoiceBook. Where would you like to go: train, bus or flight?").then(() => setVoice({ mic: convo ? "text" : "idle" })),
  stopSpeaking,
  /** Test hook: runs a recorded clip through the same path as a real press-and-release. */
  sendRecording: async (blob: Blob) => {
    if (!convo) begin("voice");
    setVoice({ channel: "voice" });
    await handleRecording(blob, 10_000);
  },
};

function VoiceController() {
  // Ask which speech engine is available now, so the first mic press starts recording at once.
  useEffect(() => {
    void pickSttMode();
    void refreshTtsStatus();
  }, []);

  // Remember taps for the agent, and keep the log file current.
  useEffect(() => {
    let seen = store.get().log.length;
    return store.subscribe(() => {
      const log = store.get().log;
      if (log.length < seen) seen = 0; // session reset
      const fresh = log.slice(seen);
      seen = log.length;
      if (!convo || !fresh.length) return;
      for (const e of fresh) {
        if (e.source !== "ui") continue;
        const text = describeUiEvent(e);
        if (text) convo.screenUpdates.push(text);
      }
      scheduleSave();
    });
  }, []);

  // Save the conversation if the page is closed mid-chat.
  useEffect(() => {
    const onHide = () => {
      if (convo && !convo.endedAt) {
        convo.endedAt = new Date().toISOString();
        void saveLog(convo);
      }
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  return null;
}

export function VoiceProvider({ children }: { children: React.ReactNode }) {
  return (
    <>
      <VoiceController />
      {children}
    </>
  );
}

export function clearTranscript() {
  setVoice({ transcript: [], lastAgentLine: null });
}

if (typeof window !== "undefined" && "speechSynthesis" in window) {
  // Chrome loads voices lazily; asking once early means the Indian English voice is ready.
  window.speechSynthesis.getVoices();
}

if (typeof window !== "undefined") {
  // Debug handle in the browser console.
  (window as unknown as Record<string, unknown>).voicebookVoice = {
    get state() {
      return state;
    },
    voice,
  };
}
