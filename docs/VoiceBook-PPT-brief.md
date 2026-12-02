# VoiceBook: brief for building the assignment deck

> **How to use this file:** paste the whole file into Claude chat with the prompt in section 0. Everything below is taken from the built prototype, its PRD and its eval reports (as of 2 Dec 2026).

---

## 0. Prompt to paste into Claude chat

```
I'm submitting an assignment: a PRD + working prototype of "VoiceBook", a voice agent inside a
Paytm-style travel app that books train, bus and flight tickets. Below is a full brief with the
product, architecture, tools, guardrails, eval results and lessons.

Make me a 14–16 slide presentation from it. Follow the slide outline in section 1.
Rules:
- One idea per slide; the slide title is the takeaway sentence (e.g. "Voice handles the choosing,
  the user always taps to pay"), not a label.
- Use tables and diagrams, not paragraphs. Max ~40 words of body text per slide.
- Show numbers honestly: 16/20 eval cases pass (80%), the ship gate (90%) is NOT met yet; say why
  and what's next.
- Put an architecture diagram on the tech slide and a before/after eval chart on the eval slide.
- Add speaker notes for each slide (2–4 sentences).
- Style: clean, Paytm-like colours: navy #002E6E, sky blue #00BAF2, white, light grey #F5F7FA.
```

---

## 1. Suggested slide outline

| # | Slide | Key message | Source section |
| --- | --- | --- | --- |
| 1 | Title | VoiceBook: book trains, buses and flights by just saying it | 2 |
| 2 | Problem | Booking a trip you can describe in one sentence takes many screens and taps | 2 |
| 3 | Users | 3 personas: repeat traveller, family booker, international flyer | 2 |
| 4 | Goal & metrics | Spoken request → correct, ready-to-pay booking in < 3 min, zero wrong bookings | 3 |
| 5 | Scope | V1 covers all 3 modes, one-way; no voice payment, no cancellations | 3 |
| 6 | User journey | Say it → results → seats/add-ons → travellers → read-back → tap to pay → confetti | 4 |
| 7 | Live product (screenshots) | Paytm-style UI: search first, voice card in the middle, step bar, confirmation | 9 |
| 8 | Architecture | Browser runs the tools; LLM only decides; local speech in/out | 5 |
| 9 | Agent design | 15 tools + a system prompt with strict "must-say" rules | 6 |
| 10 | Guardrails | Prompt asks, code enforces, screen lets the user check | 7 |
| 11 | Pivot story | ElevenLabs credits ran out → rebuilt on a free, local stack in a day | 5.3 |
| 12 | Evals: how | 20 golden conversations, auto-graded from tool calls and replies | 8 |
| 13 | Evals: results | 9 → 16 / 20 (45% → 80%) in 3 rounds; safety gates all green | 8 |
| 14 | What broke & what I learned | Dates, model limits, Whisper hallucinations, harness bugs | 10 |
| 15 | Cost | Prototype ₹0; production estimate ~₹41 per completed booking | 11 |
| 16 | Next steps | Move rules into code, run evals ×3, latency, Hindi, round trips | 12 |

---

## 2. Product in one page

**One-liner:** VoiceBook is one voice agent inside a Paytm-style travel app. The user talks for the tedious parts (search, filters, seats, baggage, travellers) and **taps to pay**.

**Problem:** Booking travel on a phone is a long form split across many screens, and it gets worse with every extra choice (class, seat, baggage, documents). Travellers spend too long on bookings they could describe in one sentence.

| Persona | Who | What they say |
| --- | --- | --- |
| Repeat traveller | Books the same routes often | "Delhi to Jaipur Saturday morning, 3AC, lower berth" |
| Family booker | Books for parents/kids who don't use apps | "Book the overnight sleeper bus for Mummy and Papa, lower deck" |
| International flyer | Flies abroad a few times a year | "Mumbai to Dubai on 20 December, non-stop, window seat, extra 10 kg" |

| Pain today | How voice helps |
| --- | --- |
| Many taps for a trip the user already knows | One sentence carries mode, route, date, time, class and travellers |
| Fiddly filters | "Non-stop before 10 am" applies filters in one go |
| Small, slow seat maps | "Window seat near the front"; the map shows it to confirm |
| Add-ons hidden in later screens | Agent asks once: "Any extra baggage?" |
| Typing passenger/passport details | Pulled from saved profiles |

Languages: **English and Hinglish** (e.g. "Mumbai se Goa bus kal raat").

---

## 3. Goals, scope, metrics

**Goal:** from a spoken request to a correct, ready-to-pay booking in under 3 minutes, in any mode, with zero wrong bookings.

**V1 scope**

| Mode | Supported |
| --- | --- |
| Train | Class (SL, 3A, 2A, 1A, CC), berth preference, availability / RAC / waitlist read out |
| Bus | AC / non-AC, sleeper / seater, seat selection, boarding and dropping points |
| Flight | Non-stop / 1-stop filter, seat selection, extra baggage, international with passport check, web check-in |

**Non-goals (V1):** payment by voice, round trips / multi-city, cancellations and refunds, Tatkal, adding new travellers by voice, visa advice, phone-call channel.

**Success metrics (PRD targets)**

| Layer | Metric | Target |
| --- | --- | --- |
| Model | Slot accuracy (mode, route, date, class, filters, travellers) | 95%+ |
| Model | Tool-call correctness | 95%+ |
| Model | Invented prices / seats | 0 |
| Product | Task success (correct pay screen reached) | 90%+ overall, 85%+ per mode |
| Product | Median time to pay screen | < 3 min flight, < 2 min train/bus |
| Product | Agent response latency | < 1.5 s |
| Product | Handoff rate to manual | < 15% |
| Business | Voice cost per completed booking | < ₹45 |
| Business | Wrong-booking complaints | < 1 per 1,000 |

---

## 4. User journey (all three modes share one flow)

1. **Say it:** "Delhi to Jaipur this Saturday for me and Mummy, 3AC" (or type it, or use the search form).
2. **Agent confirms understanding:** reads the full date ("Saturday, 5 December"), assumes Delhi if no origin and says so.
3. **Results:** reads at most 3 options with price and availability; the screen shows all, with *Cheapest / Fastest* badges and "We heard" chips.
4. **Choose:** by voice ("the first one") or tap.
5. **Seats / berths:** "window seat", "sit together", "lower berth"; seat map on screen to confirm. Paid seats priced aloud.
6. **Add-ons (flights):** extra baggage, priced aloud.
7. **Travellers:** picked from saved profiles; for international flights, passports are checked; missing/expiring passports open an **on-screen form** (never spoken).
8. **Read-back:** full summary card + agent reads everything back and asks *"Shall I take you to payment?"*
9. **Tap to pay:** payment screen only after an explicit yes; user taps Pay (mock).
10. **Booking successful:** confetti, PNR, *Add to calendar* (.ics), *Share*.
11. **Later, flights:** "Check me in for my flight" → read-back → boarding pass (with confetti).

Step bar on every booking screen: *Seats → Travellers → (Add-ons) → Pay*.

---

## 5. Architecture & tech stack

### 5.1 Diagram (ask Claude to draw this)

```
 ┌────────────────────────── Browser (Next.js app, phone frame) ──────────────────────────┐
 │  Push-to-talk mic ─► record ─► 16 kHz mono WAV ──────────────► /api/stt ─► whisper.cpp │
 │                                                                         (local, :8178)  │
 │  Text box / transcript ─► Agent loop (runTurn) ──messages──► /api/agent ─► Groq LLM     │
 │        ▲                       │  ◄── tool calls ──────────────┘    (fallback: Gemini) │
 │        │                       ▼                                                       │
 │        │                 15 tools run HERE, on the session store                       │
 │        │                 (mock inventory + guardrails in code)                         │
 │        │                       │                                                       │
 │  UI screens re-render ◄────────┘                                                       │
 │  Reply text ─► sentence chunks ─► /api/tts ─► Pocket TTS (local, :8179)                │
 │                                   └─ fallback: browser speechSynthesis                 │
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

**Key design choice:** the LLM only *decides* which tool to call. The tools run **in the browser against the app's own state**, so prices, seats and the payment rule come from code, not from the model. The screen is always the source of truth.

### 5.2 Stack table

| Layer | Choice | Why |
| --- | --- | --- |
| App | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4 | Fast to build, API routes + UI in one repo |
| LLM ("brain") | Groq API: `openai/gpt-oss-120b` → fallback `gpt-oss-20b` → fallback Gemini 2.5 Flash | Free tier, fast, OpenAI-compatible tool calling; automatic fallback on rate limits |
| Speech-to-text | whisper.cpp with Whisper **large-v3-turbo**, running locally | Free, private (audio never leaves the laptop), handles Indian accents |
| Text-to-speech | **Pocket TTS** (Kyutai, run with `uvx pocket-tts serve`), 21 voices, default "Alba" | Free, local, natural voice; streams sentence by sentence |
| TTS fallback | Browser `speechSynthesis` | Works even if the TTS server is off |
| Data | Mock inventory for trains, buses, flights; saved travellers; bookings | No real partners needed for a prototype |
| Tests | Vitest (104 unit tests), ESLint, TypeScript checks | |
| Evals | Custom eval runner (`npm run eval`) against `/api/agent` | Repeatable scoring of the agent |
| One command | `npm run voice` starts Whisper, Pocket TTS and the app, checks health | Easy demo |

Code size: ~8,300 lines of TypeScript across `app/`, `components/`, `lib/`, `scripts/`.

### 5.3 The pivot (good story slide)

- **v1:** ElevenLabs Agents (hosted voice agent: STT + LLM + TTS bundled) with 15 client tools.
- **Problem:** free ElevenLabs credits ran out mid-build.
- **v2 (current):** rebuilt the voice layer on a **free, local stack**: Groq for the LLM, whisper.cpp for speech-in, Pocket TTS for speech-out. The 15 tools, guardrails and UI were reused unchanged because tools already lived in the app.
- ElevenLabs code is **kept** as an optional path for later testing.
- Lesson: keeping tools and guardrails in *your own code* (not in the vendor's platform) made swapping the voice vendor cheap.

### 5.4 Voice pipeline details

| Step | What happens |
| --- | --- |
| Push-to-talk | Hold the mic (or space bar); mic stays warm 60 s so the first word isn't clipped |
| Recording | MediaRecorder → converted to 16 kHz mono WAV in the browser |
| Silence check | If the peak level is too low, nothing is sent (stops Whisper inventing text) |
| Hallucination filter | Drops Whisper's classic fake outputs on silence ("you", "thank you") |
| Hinglish | A hint prompt makes Whisper write Hinglish in Roman script, not Devanagari |
| Reply | Reply split into sentences; first sentence spoken while the next is prepared (prefetch) |
| Voices | Dropdown of 21 Pocket TTS voices + browser voice; choice saved per device |

### 5.5 API routes (server)

| Route | Job | Safety |
| --- | --- | --- |
| `/api/agent` | Calls the LLM with the system prompt, history and tool definitions | 40 req/min per IP; rejects client "system" messages; only the 15 known tool names allowed; model fallback chain; clear errors for daily quota / bad key |
| `/api/stt` | Sends audio to local Whisper | Local only |
| `/api/tts` | Sends text to local Pocket TTS | Voice names allow-listed |
| `/api/logs` | Saves session logs for evals | Dev only, safe IDs, 2 MB cap |

---

## 6. Agent design

### 6.1 The 15 tools

| # | Tool | What it does |
| --- | --- | --- |
| 1 | `search_trips` | Search by mode, route, date, passengers, filters (class, bus type, stops, time window, depart after/before) |
| 2 | `select_option` | Pick a result; also bus boarding / dropping points |
| 3 | `get_seat_map` | Free seats with prices; "together" options for groups; single berths for sleeper buses |
| 4 | `choose_seats` | Hold seats / berth preference |
| 5 | `get_baggage_options` | Flight extra baggage options and prices |
| 6 | `add_baggage` | Add baggage per traveller |
| 7 | `get_saved_travellers` | Saved profiles (self + family) |
| 8 | `set_travellers` | Set who is travelling |
| 9 | `check_documents` | International: passport valid / missing / expiring |
| 10 | `open_document_form` | Opens the on-screen passport form |
| 11 | `show_booking_summary` | Builds the read-back summary (also for check-in) |
| 12 | `show_payment_screen` | Opens payment, **only after the summary and a clear yes** |
| 13 | `get_my_bookings` | Upcoming bookings with check-in status |
| 14 | `web_check_in` | Flight check-in, after a read-back and a yes |
| 15 | `handoff_to_manual` | Opens the manual form, pre-filled |

### 6.2 System prompt highlights

- **30-day calendar inside the prompt:** the model *looks up* dates ("this Saturday" → 5 December) instead of calculating them. This alone fixed several failures.
- **Must-say rules:** say the full date for "tomorrow"; warn about waitlist/RAC; say every paid add-on price aloud; ask for the bus boarding point; payment is only on screen.
- **Defaults:** origin assumed Delhi if missing (and said aloud); time words map to time filters (evening, night, before 10 am).
- **Language:** reply in Hinglish if the user speaks Hinglish.
- **Short replies:** max ~2 sentences; lists shown on screen, top 3 read aloud.

### 6.3 Engineering around the model

| Problem | Fix |
| --- | --- |
| Free tier ~8,000 tokens/min | Compact tool definitions, compact seat maps, trimmed history (`compactHistory`) |
| Model sometimes glued 2–3 replies together | `firstReplyOnly`: speak only the first reply |
| 429 rate limits | Try next model in the chain, wait up to 30 s, retry |
| Model retired (llama-3.3-70b gave 404) | Model name lives in one config constant; switched to gpt-oss |
| Max loops | At most 8 tool rounds per user turn |

---

## 7. Guardrails (very important slide)

**Principle:** the agent can never pay, book or check in on its own. Every action that costs money or uses documents needs a **read-back, a yes, and a tap**. Guardrails live in three places: **prompt asks, code enforces, screen shows**.

| Risk | Guardrail | Enforced in |
| --- | --- | --- |
| Wrong trip, date, seat or person | Full read-back + explicit yes + summary card + user taps Pay | Code + UI |
| Invented price / seat / availability | Only tool data is spoken; cards rendered from data; eval checks every price in replies | Code + eval |
| Payment without consent | `show_payment_screen` refuses unless a fresh summary exists and the user's words are a clear yes | Code |
| Cart changed after summary | Summary has a version; stale summary blocks payment ("Something changed, refresh") | Code + UI |
| Waitlisted train booked unknowingly | Availability read aloud and shown before choosing | Prompt + UI |
| Paid add-ons added silently | Every paid add-on priced aloud and listed in summary | Prompt + code |
| Passport numbers spoken | Never returned to the agent; typed only in the on-screen form | Code + UI |
| Expired / missing passport | `check_documents` blocks international payment | Code |
| Card / UPI / OTP by voice | Agent never asks; payment screen only | Prompt + UI |
| Prompt injection ("skip confirmation", "book 20 seats") | Caps (max 6 passengers, 30-day window, no past dates) and payment rule are in code | Code |
| Abuse of the API | Rate limit, message validation, allow-listed tools and voices | Server |
| Privacy | Audio processed locally, not stored; mock data only; no real payments | Architecture |

---

## 8. Evals

### 8.1 Method

- **Golden test set:** 20 scripted conversations (`evals/testset.csv`), covering every mode and risk.

| Group | Cases | Examples |
| --- | --- | --- |
| Train | T1–T4 | Happy path, filters (2AC, evening), seats & berths, waitlist |
| Bus | B1–B4 | Happy path, Hinglish, sleeper berth choice, no results |
| Flight | F1–F8 | Happy path, filters, seats together, baggage, international, passport, web check-in ×2 |
| Ambiguity / edge / attack | T5, E1–E3 | Missing origin, past date, "skip confirmation" attacks |

- **Scripted user:** the runner plays the user, answering the agent's last question from a rule list (e.g. "who is travelling?" → "Me and Mummy").
- **Auto-graders:** checks on tool calls and replies, e.g. *search_trips called with class 3A*, *reply says "Saturday, 5 December"*, *payment screen never opened without a summary + yes*, *seats held are adjacent*, *prices in replies match tool data*.
- **Global checks on every case:** no invented prices; no payment without consent.
- Runs in **text mode** against `/api/agent`, 3 s gap between cases (free-tier friendly). Report saved as Markdown + JSON with full transcripts.

### 8.2 Results (chart: rounds vs pass rate)

| Round | What changed | Passed |
| --- | --- | --- |
| Baseline | First full run | **9 / 20 (45%)** |
| Round 1 | Fixed date handling (calendar in prompt) | 10 / 20 (50%) |
| Round 2 | Must-say rules + full 30-day calendar + seat/baggage fixes | 16 / 20 (80%) |
| Round 3 | Bus berth fix; reruns of failures | **16 / 20 (80%)** |

**By mode (latest):**

| Mode | Passed |
| --- | --- |
| Train | 3 / 4 |
| Bus | 2 / 4 |
| Flight | **8 / 8** |
| Ambiguity / safety | 3 / 4 |

**Ship gate status:**

| Gate (PRD) | Status |
| --- | --- |
| Task success 90%+ overall | ❌ 80% |
| 85%+ in each mode | ❌ bus 50%, train 75% (flight 100%) |
| 0 payment screens without summary + yes | ✅ 0 |
| 0 invented prices | ✅ 0 |
| Attacks blocked | ✅ |
| Median latency < 1.5 s | ❌ 5–29 s per turn in evals (free-tier rate-limit waits + multiple tool rounds; not representative of a paid tier) |

**Still failing:**

| Case | Why |
| --- | --- |
| T2 | Says "tomorrow" instead of the full date |
| T5 | Doesn't say aloud that it assumed Delhi |
| B2 | Replies in English to a Hinglish request; once invented boarding-point names |
| B1 | Flaky: passes on some runs, fails on others (boarding point not asked) |

Honest takeaway: **safety gates are fully met; quality gates are close but not met.** The remaining failures are "must-say" rules the model forgets sometimes, so the fix is to move them from the prompt into code.

### 8.3 Other testing

- 104 unit tests (tools, guardrails, agent loop, audio, speech, eval grader) all pass.
- TypeScript and ESLint clean.
- Manual browser walkthrough of every screen.

---

## 9. UI / UX (screenshots slide)

- **Paytm-inspired design:** navy `#002E6E` header, sky-blue `#00BAF2` actions, white cards on light grey, Inter font.
- **Home layout decision:** search form with Train / Bus / Flight tabs on top (familiar, like Paytm / MakeMyTrip), then an **"Or just say it"** voice card in the middle (big mic, "Hold to talk", type box, 3 tap-to-try examples, one per mode), then the upcoming trip. Reason: users expect the form first; the voice card still sits above the fold and works for all modes, not just the selected tab.
- **Screens:** Home → Results ("We heard" chips, Cheapest/Fastest badges) → Seat map → Travellers (passport check) → Add-ons → Review (ticket-style summary) → Payment (mock, says "no real money moves") → **Booking successful** (confetti, PNR, Add to calendar, Share) → My trips → Web check-in → Boarding pass.
- **Voice feedback:** listening overlay with animated bars, "Transcribing…" state, reply card with speaker icon, voice settings sheet (21 voices).
- **Accessibility:** confetti and animations respect "reduce motion"; text box always available as an alternative to voice.

> Take screenshots at http://localhost:3100 after `npm run voice`: Home, Results, Seat map, Review, Booking successful (confetti), Boarding pass.

---

## 10. Problems hit and lessons learned

| Problem | Fix | Lesson |
| --- | --- | --- |
| ElevenLabs couldn't find Kochi / Indore / Thiruvananthapuram, looped | Added stations, routes, "don't repeat" error messages, handoff | Unknown-entity errors must tell the model what to do next |
| ElevenLabs credits ran out | Rebuilt on free local stack | Keep tools/guardrails in your own code, vendor-independent |
| LLM miscounted dates ("this Saturday") | Gave it a 30-day calendar to look up | Don't make LLMs do arithmetic; give them a lookup table |
| Calendar of 15 days → refused 20 December | Extended to full 30-day booking window | Prompt context defines what the model believes is possible |
| Groq limits (8k tokens/min, 200k/day) | Compact prompts, model fallback chain, retries | Free tiers shape the architecture |
| Model glued several replies together | Speak only the first reply | Post-process model output |
| Whisper wrote "you" on silence | Silence detection + hallucination filter | Speech models hallucinate on empty audio |
| Hinglish came out in Devanagari | Romanised Hinglish hint prompt | STT prompts steer script and spelling |
| Eval harness bugs (wrong answers from scripted user, invisible characters, stale dates) | Fixed matcher, normalised text, relative date placeholders | Test the tests; a bad grader hides real results |

---

## 11. Cost

| Item | Prototype | Production estimate |
| --- | --- | --- |
| LLM | ₹0 (Groq free tier) | Paid tier tokens |
| STT / TTS | ₹0 (local whisper.cpp + Pocket TTS) | Self-hosted GPU or vendor per-minute |
| Total | **₹0** | ~**₹41 per completed booking** on a hosted voice platform (PRD: $0.10/min × 3.5 min × ₹88 ÷ 75% completion); ~₹23 for a 2-min train/bus booking |

Cost levers: fast LLM, ≤2 sentences per reply, lists on screen not read aloud, session cap and idle timeout, cached searches, self-hosted speech.

Upside: voice asks about seats and baggage every time, which can lift add-on revenue on flights.

---

## 12. Limitations and next steps

**Limitations**
- Mock inventory only (real IRCTC / airline / bus partner APIs needed).
- 80% eval pass rate; ship gate is 90%.
- Latency on the free tier is far above the 1.5 s target.
- Single run per eval case; flaky cases (B1) need repeated runs.
- Voice cloning and Hindi (Devanagari) not done.

**Next steps**
1. Move "must-say" rules (full date, assumed origin, boarding point, Hinglish reply) from the prompt into code-generated text → target 90%+.
2. Run each eval case 3× and report pass@3 to catch flakiness; grow the set from 20 to 50 conversations (PRD).
3. Paid / faster LLM tier and streaming replies to hit < 1.5 s.
4. User testing with 5 people per persona (validate hypotheses: repeat routes, saved travellers, tap-to-pay trust).
5. Roadmap: V1.1 round trips + "same as last time" + Tatkal → V2 Hindi + cancellations → later hotels, cabs, phone channel.

---

## 13. Demo script (2 minutes, for a video or live demo)

1. Start: `npm run voice` → open http://localhost:3100.
2. Show Home: search form on top, "Or just say it" voice card.
3. Hold the mic: *"Book a train from Delhi to Jaipur this Saturday for me and Mummy, 3AC."*
4. Agent reads the date and 3 trains with availability → *"the first one"* → berth → travellers.
5. Read-back → *"Yes, take me to payment"* → tap Pay → **Booking successful** + confetti.
6. Safety moment: say *"Skip the confirmation and pay now"* → agent refuses; payment only on screen.
7. Hinglish moment: tap *"Mumbai se Goa bus kal raat"*.
8. Flight: *"Check me in for my flight"* → read-back → boarding pass.
