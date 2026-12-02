#!/usr/bin/env node
// npm run voice: starts the whole local VoiceBook stack in one terminal.
//   Whisper (speech to text, whisper.cpp)  http://127.0.0.1:8178
//   Pocket TTS (text to speech)            http://127.0.0.1:8179
//   VoiceBook app (Next.js)                http://localhost:3100
// Ports can be changed with APP_PORT, WHISPER_PORT and TTS_PORT. Ctrl-C stops everything.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_PORT = Number(process.env.APP_PORT ?? 3100);
const WHISPER_PORT = Number(process.env.WHISPER_PORT ?? 8178);
const TTS_PORT = Number(process.env.TTS_PORT ?? 8179);
const WHISPER_BIN = process.env.WHISPER_BIN ?? path.join(os.homedir(), ".local/src/whisper.cpp/build/bin/whisper-server");
const WHISPER_MODEL = process.env.WHISPER_MODEL ?? path.join(root, "models/ggml-large-v3-turbo.bin");
const POCKET_TTS = "pocket-tts@4.0.1";
const MY_VOICE = path.join(root, "voices/me.wav");

const color = { whisper: "\x1b[35m", tts: "\x1b[36m", app: "\x1b[32m", voice: "\x1b[33m", reset: "\x1b[0m", red: "\x1b[31m", bold: "\x1b[1m" };
const say = (who, msg) => console.log(`${color[who] ?? ""}[${who}]${color.reset} ${msg}`);
const fail = (msg) => {
  console.error(`${color.red}${color.bold}✗ ${msg}${color.reset}`);
  process.exit(1);
};

// ---- checks before starting anything ----

function onPath(cmd) {
  return spawnSync("/bin/sh", ["-c", `command -v ${cmd}`]).status === 0;
}

/** A port is busy if anything accepts a connection on it (IPv4 or IPv6, any interface). */
function portFree(port) {
  const tryConnect = (host) =>
    new Promise((resolve) => {
      const sock = net.connect({ port, host });
      sock.setTimeout(800);
      sock.once("connect", () => {
        sock.destroy();
        resolve(true);
      });
      sock.once("timeout", () => {
        sock.destroy();
        resolve(false);
      });
      sock.once("error", () => resolve(false));
    });
  return Promise.all([tryConnect("127.0.0.1"), tryConnect("::1")]).then(([a, b]) => !a && !b);
}

/** Reads one variable from .env.local without printing it. */
function envLocal(name) {
  try {
    const line = readFileSync(path.join(root, ".env.local"), "utf8")
      .split("\n")
      .find((l) => l.trim().startsWith(`${name}=`));
    return line ? line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "") : undefined;
  } catch {
    return undefined;
  }
}

const problems = [];
if (!existsSync(WHISPER_BIN)) problems.push(`whisper-server not found at ${WHISPER_BIN}. See README > Local voice setup, step 2.`);
if (!existsSync(WHISPER_MODEL)) problems.push(`Whisper model not found at ${WHISPER_MODEL}. See README > Local voice setup, step 3.`);
if (!onPath("uvx")) problems.push("uvx not found (needed for Pocket TTS). See README > Local voice setup, step 1.");
if (!envLocal("GROQ_API_KEY")) problems.push("GROQ_API_KEY is missing from .env.local, so the agent can't think. See README > Local voice setup, step 4.");
if (problems.length) fail(`Can't start yet:\n  - ${problems.join("\n  - ")}`);

for (const [name, port, env] of [
  ["app", APP_PORT, "APP_PORT"],
  ["Whisper", WHISPER_PORT, "WHISPER_PORT"],
  ["Pocket TTS", TTS_PORT, "TTS_PORT"],
]) {
  if (!(await portFree(port)))
    fail(`Port ${port} (${name}) is already in use. Is VoiceBook already running in another terminal? Stop it, or pick another port, e.g. ${env}=${port + 100} npm run voice`);
}

// ---- start the three processes ----

const children = [];
let stopping = false;

function start(who, cmd, args, extraEnv = {}) {
  const child = spawn(cmd, args, { cwd: root, env: { ...process.env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });
  const pipe = (stream) => {
    let buf = "";
    stream.on("data", (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n|\r/);
      buf = lines.pop() ?? "";
      for (const l of lines) if (l.trim() && !QUIET.some((q) => q.test(l))) say(who, l);
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);
  child.on("exit", (code, signal) => {
    if (stopping) return;
    if (who === "app") {
      say("voice", `${color.red}The app stopped (${signal ?? `exit ${code}`}). Stopping everything.${color.reset}`);
      shutdown(1);
    } else {
      say("voice", `${color.red}${who} stopped (${signal ?? `exit ${code}`}). The app keeps running: ${who === "tts" ? "replies use the browser voice" : "type instead of talking"}.${color.reset}`);
    }
  });
  children.push(child);
  return child;
}

// whisper.cpp prints a lot of model-loading detail; keep the output readable.
const QUIET = [/^whisper_(init|model|backend|default_buffer)/, /^ggml_/, /^\s*(system_info|main: processing|whisper_print_timings)/, /Unauthenticated requests to the HF Hub/i];

const ttsEnv = { HF_HUB_DISABLE_XET: "1" }; // plain HTTP downloads resume reliably on slow connections
const hfToken = envLocal("HF_TOKEN");
const cloning = existsSync(MY_VOICE) && Boolean(hfToken);
if (cloning) ttsEnv.HF_TOKEN = hfToken; // only needed (and only downloads the cloning model) once voices/me.wav exists

say("voice", `Starting Whisper on ${WHISPER_PORT}, Pocket TTS on ${TTS_PORT}, app on ${APP_PORT}${cloning ? " (voice cloning on: voices/me.wav)" : ""}…`);
start("whisper", WHISPER_BIN, ["-m", WHISPER_MODEL, "--host", "127.0.0.1", "--port", String(WHISPER_PORT), "-l", "auto", "-nt", "-t", "6"]);
start("tts", "uvx", [POCKET_TTS, "serve", "--host", "127.0.0.1", "--port", String(TTS_PORT)], ttsEnv);
start("app", "npx", ["next", "dev", "--port", String(APP_PORT)], {
  WHISPER_URL: `http://127.0.0.1:${WHISPER_PORT}`,
  TTS_URL: `http://127.0.0.1:${TTS_PORT}`,
});

// ---- wait until all three answer ----

async function up(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

const checks = {
  whisper: `http://127.0.0.1:${WHISPER_PORT}/`,
  tts: `http://127.0.0.1:${TTS_PORT}/health`,
  app: `http://localhost:${APP_PORT}/`,
};
const ready = new Set();
let slowTold = false;
const startedAt = Date.now();
const timer = setInterval(async () => {
  for (const [who, url] of Object.entries(checks)) {
    if (!ready.has(who) && (await up(url))) {
      ready.add(who);
      say(who, `${color.bold}ready${color.reset} (${((Date.now() - startedAt) / 1000).toFixed(0)}s)`);
    }
  }
  if (ready.size === 3) {
    clearInterval(timer);
    console.log(`\n${color.bold}${color.app}VoiceBook is ready: open http://localhost:${APP_PORT} in Chrome.${color.reset}  Hold the mic to talk. Ctrl-C stops everything.\n`);
  } else if (!slowTold && Date.now() - startedAt > 120_000 && ready.has("app") && !ready.has("tts")) {
    slowTold = true;
    say("voice", `Pocket TTS is still starting (its first run downloads ~236 MB). Meanwhile the app works at http://localhost:${APP_PORT}, replying with the browser voice.`);
  }
}, 1000);

// ---- Ctrl-C stops all three ----

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  say("voice", "Stopping Whisper, Pocket TTS and the app…");
  for (const c of children) if (c.exitCode == null) c.kill("SIGTERM");
  setTimeout(() => {
    for (const c of children) if (c.exitCode == null) c.kill("SIGKILL");
    process.exit(code);
  }, 3000).unref();
  Promise.all(children.map((c) => (c.exitCode != null ? null : new Promise((r) => c.once("exit", r))))).then(() => process.exit(code));
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
