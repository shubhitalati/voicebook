# VoiceBook prototype

Voice agent that books train, bus and flight tickets, built from [PRD.md](PRD.md). **Mock data only: no real bookings, payments or passport data.**

**Live demo:** https://voicebook-iota.vercel.app. Hold the mic or type. On the live site, speech-to-text runs on **Groq's hosted Whisper** (free tier: about 2,000 audio requests a day) and replies use the browser's voice. Pocket TTS voices need the local setup below.

Runs on a **free, local stack**: the agent's brain is Groq (free tier), speech-to-text is Whisper running on your Mac, and replies are spoken by Pocket TTS running on your Mac. Nothing you say leaves your computer except the text sent to Groq.

```bash
npm run dev      # starts Whisper + Pocket TTS + the app (same as npm run voice), then open http://localhost:3100
```

Pocket TTS is the default voice for every reply (Alba). The browser's built-in voice is only a fallback when Pocket TTS isn't running.

## Local voice setup

One-time setup on a Mac (tested on Apple Silicon, macOS 26). No Homebrew or admin password needed; everything installs into your home folder.

1. **Install uv** (runs Pocket TTS), from Astral's official installer:
   ```bash
   curl -LsSf https://astral.sh/uv/install.sh | sh
   ```
2. **Build whisper.cpp** (speech to text, uses the Mac's GPU via Metal). cmake comes through uv:
   ```bash
   uv tool install cmake
   git clone --depth 1 --branch v1.9.5 https://github.com/ggml-org/whisper.cpp ~/.local/src/whisper.cpp
   cd ~/.local/src/whisper.cpp && cmake -B build -DGGML_METAL=ON -DCMAKE_BUILD_TYPE=Release && cmake --build build -j 8 --config Release
   ```
3. **Download the Whisper model** (large-v3-turbo, 1.6 GB) into this project:
   ```bash
   mkdir -p models && curl -L -o models/ggml-large-v3-turbo.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin
   ```
4. **Add your Groq key** (free at console.groq.com) to `.env.local`:
   ```
   GROQ_API_KEY=...
   ```
5. **Install the app and start everything:**
   ```bash
   npm install
   npm run voice
   ```
   The first run of Pocket TTS downloads its model (about 236 MB) and each voice the first time it is used; later starts take about 10 seconds. When the terminal says **"VoiceBook is ready"**, open **http://localhost:3100** in Chrome and allow the microphone.

**Using it:** hold the mic button (or Space when it is focused), speak, let go. English and Hinglish both work. Wait for the button to turn red on the very first press. You can also type in the box under the mic. The gear on the home screen picks the reply voice (21 Pocket TTS voices; default Alba) and plays a sample.

**Ctrl-C** in the `npm run voice` terminal stops all three servers.

### What runs where

| Service | Port | Started by | If it's down |
| --- | --- | --- | --- |
| App (Next.js) | 3100 | `npm run dev` / `npm run voice` (app only: `npm run dev:app`) | nothing works |
| Whisper (whisper.cpp) | 8178 | `npm run voice` (or `npm run stt`) | with `STT_PROVIDER=auto` the mic falls back to Groq Whisper; with `local` it asks you to type |
| Pocket TTS | 8179 | `npm run voice` (or `npm run tts`) | replies use the browser's built-in voice |

Change ports with `APP_PORT`, `WHISPER_PORT`, `TTS_PORT`, e.g. `APP_PORT=3200 npm run voice`. If a port is busy, `npm run voice` stops and says which one.

### Speech-to-text engine (`STT_PROVIDER`)

Set in `.env.local` (locally) or in the Vercel project's environment variables.

| Value | What the mic uses |
| --- | --- |
| `auto` (default) | Local Whisper on your Mac. If it isn't running, Groq's hosted Whisper. On Vercel (where `VERCEL` is set) it goes straight to Groq. |
| `local` | Only local Whisper. Audio never leaves your Mac; if Whisper is down, you're asked to type. |
| `groq` | Only Groq's hosted Whisper (`whisper-large-v3`; override with `GROQ_STT_MODEL`). |

Groq speech-to-text uses the same `GROQ_API_KEY` as the agent. Free tier: about 2,000 audio requests a day (each request counts as at least 10 seconds). If the limit is hit, the mic says so and you can type. If no engine is available at all, Chrome, Edge and Safari fall back to the browser's own speech recognition.

The server log shows `[stt] groq 3.7s of audio` for each Groq request, so you can see which engine answered and estimate usage.

### Your own voice (optional, deferred)

Pocket TTS can speak in your voice, but its voice-cloning model needs free Hugging Face access:
1. Create an account at huggingface.co, open **huggingface.co/kyutai/pocket-tts** and accept the terms.
2. Create a **read** token in your Hugging Face settings and add `HF_TOKEN=...` to `.env.local`.
3. Record 10-20 seconds of yourself speaking clearly in a quiet room, save it as `voices/me.wav`.
4. Restart `npm run voice` and choose **My voice** under the gear.

`npm run voice` only passes `HF_TOKEN` to Pocket TTS once `voices/me.wav` exists, so the cloning model isn't downloaded until you use it. Until then, choosing "My voice" falls back to Alba.

### Troubleshooting

- **Hinglish comes out in Devanagari or garbled:** the app sends Whisper a short romanised hint (`WHISPER_HINT` in `lib/audio.ts`); add any city or word Whisper keeps mishearing.
- **"Groq's free limit was hit":** the free tier allows about 8,000 tokens a minute and 200,000 a day per model. Wait, or add `GEMINI_API_KEY` to `.env.local` as a fallback.
- **Slow first start:** the Pocket TTS model and voices download once; after that they load from `~/.cache/huggingface`.
- **The browser voice speaks instead of Pocket TTS:** Pocket TTS isn't running or is still starting; the gear sheet shows its status.

## ElevenLabs (kept for later testing)

The ElevenLabs Agents setup is kept but not used by the app: the `@elevenlabs/react` and `@elevenlabs/client` packages, `NEXT_PUBLIC_AGENT_ID` in `.env.local`, the agent contract in [agent/elevenlabs-setup.md](agent/elevenlabs-setup.md), and a text smoke test that talks to that agent with the app's real tools:

```bash
npm run eleven:smoke -- "Delhi to Kochi train tomorrow"   # needs ElevenLabs credits; saved to logs/
```

The app's screens use the free local stack. Re-adding an ElevenLabs voice mode would mean wiring `useConversation` back into `components/voice.tsx`; `lib/agentTools.ts` already maps the ElevenLabs tool schemas onto the tools.

## Developer commands

```bash
npm test         # unit tests: tools, guardrails, agent loop, audio, TTS, eval grader
npm run eval     # runs evals/testset.csv against /api/agent (app must be running), writes evals/reports/
npm run eval -- T1 B1    # only some cases
npm run seed     # writes data/inventory.snapshot.json (optional, for inspection)
```

## How it fits together

| Path | What it is |
| --- | --- |
| `app/api/agent/route.ts` | The agent's brain: adds the system prompt and 15 tool definitions, calls Groq (gpt-oss-120b, then gpt-oss-20b, then Gemini if configured). Keys stay on the server. |
| `lib/agentConfig.ts` | Model names, system prompt (with a 15-day calendar so dates are looked up, not calculated), tool definitions. |
| `lib/agentLoop.ts` | One user turn: ask the model, run requested tools in the browser against the session, send results back, repeat. Used by the app and the eval runner. |
| `app/api/stt/route.ts`, `lib/audio.ts` | Speech to text: the browser records push-to-talk, converts to 16 kHz WAV, and this route forwards it to local Whisper. |
| `app/api/tts/route.ts`, `lib/tts.ts` | Text to speech via local Pocket TTS, one sentence at a time; voice list. |
| `components/voice.tsx` | Conversation state: push-to-talk, spoken replies with fallbacks, transcript, taps passed to the agent, session logs. |
| `lib/tools.ts` | The 15 tools from the PRD, with every code-level guardrail. `runTool()` logs each call. |
| `lib/data/` | Mock trains, buses and flights for the next 30 days; places and aliases; saved travellers and bookings. |
| `lib/evalChecks.ts`, `scripts/run-evals.ts`, `evals/testset.csv` | The eval set, grader and runner. |
| `scripts/voice.mjs` | `npm run voice`. |

Every conversation (voice or text) is saved to `logs/<id>.json`: transcript, every tool call with args, result and source (agent or tap), and an outcome summary. Logs stay local (gitignored), contain no audio and no passport numbers. The right-hand panel (desktop width) shows the live transcript and tool log.

## Seeded edge cases (relative to today)

- **Sold out:** every Mumbai to Goa bus, 12 days from today
- **Fare rises on select:** Air India AI 803 (Delhi to Bengaluru), +Rs 450 the first time it is selected
- **Seat becomes taken:** seat 10A on IndiGo 6E 2011 (Delhi to Mumbai) looks free, then fails when held
- **RAC / waitlist:** 12413 Jaipur SF Express 3A is always RAC 4; 12229 Lucknow Mail SL is always WL 12
- **Passports:** Shubhi and Arjun valid; Meena expires in 3 months (blocked for international); Rakesh has none
- **Bookings:** Mumbai to Dubai tomorrow (check-in open), Delhi to Bengaluru in 10 days (check-in not open)

## Where this differs from the PRD

- Voice runs locally (Whisper + Pocket TTS) with Groq as the brain, instead of ElevenLabs Agents.
- `select_option` also takes optional `boarding_point_id` / `dropping_point_id` for buses.
- `show_booking_summary` also takes optional `booking_id` + `traveller_ids` to render the **check-in** read-back. `web_check_in` refuses without it, so check-in has the same "summary + yes" rule as payment.
- `search_trips` also takes `depart_after` / `depart_before` ("non-stop before 10 am").
- `web_check_in` assigns a free seat to anyone without one (never a paid seat).
- Train results return one entry per train, with an `option_id` per class.
