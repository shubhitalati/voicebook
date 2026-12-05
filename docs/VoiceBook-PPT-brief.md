# VoiceBook: brief for building the assignment deck

> **How to use this file:** paste the whole file into Claude chat with the prompt in section 0. Everything below comes from the built prototype, its PRD, git history and eval reports (as of 5 Dec 2026).
>
> **Links:** Live demo https://voicebook-iota.vercel.app · Code https://github.com/shubhitalati/voicebook

---

## 0. Prompt to paste into Claude chat

```
I'm submitting an assignment: a PRD + working, hosted prototype of "VoiceBook", a voice agent
inside a Paytm-style travel app that books train, bus and flight tickets. Below is a full brief:
product, the build journey (how the voice stack changed and why), architecture, tools,
guardrails, eval results, production readiness and lessons.

Make me a 16–18 slide presentation from it. Follow the slide outline in section 1.
Rules:
- One idea per slide; the slide title is the takeaway sentence, not a label.
- Tables and diagrams, not paragraphs. Max ~40 words of body text per slide.
- Include the "build journey" timeline slide (section 5) as a horizontal timeline with 6 stops,
  and a "voice stack v1 → v2 → v3" comparison slide. The reviewer should see how I explored,
  hit real constraints (paid credits, production hosting) and solved them.
- Be honest with numbers: the latest full run (5 Dec) scored 15/20 (75%). The 5 misses were diagnosed and fixed the same day (2 were test-script problems, 3 were real agent bugs). The confirming rerun could not finish because the free daily token limit ran out, so the final score is still to be confirmed.
- Architecture diagram on the tech slide; before/after charts on the eval and latency slides.
- Speaker notes for each slide (2–4 sentences).
- Style: Paytm-like colours: navy #002E6E, sky blue #00BAF2, white, light grey #F5F7FA.
- Put the live demo link and GitHub link on the title slide and the last slide.
```

---

## 1. Suggested slide outline

| # | Slide | Key message | Section |
| --- | --- | --- | --- |
| 1 | Title | VoiceBook: book trains, buses and flights by just saying it (live link + GitHub) | 2 |
| 2 | Problem | A trip you can describe in one sentence takes many screens and taps | 2 |
| 3 | Users | Repeat traveller, family booker, international flyer | 2 |
| 4 | Goal & metrics | Spoken request → correct, ready-to-pay booking in < 3 min, zero wrong bookings | 3 |
| 5 | Scope | V1: all 3 modes, one-way; no voice payment, no cancellations | 3 |
| 6 | User journey | Say it → results → seats/add-ons → travellers → read-back → tap to pay → confetti | 4 |
| 7 | **Build journey (timeline)** | 6 days, 3 voice stacks: each switch forced by a real constraint | 5 |
| 8 | **Voice stack v1 → v2 → v3** | ElevenLabs (paid credits) → local Whisper + Pocket TTS (laptop only) → Groq Whisper + browser voice (works in production) | 5 |
| 9 | Live product (screenshots) | Paytm-style UI: search first, voice card, step bar, booking successful | 10 |
| 10 | Architecture | LLM only decides; the app runs the 15 tools and enforces the rules | 6 |
| 11 | Agent design | 15 tools + a system prompt with strict "must-say" rules | 7 |
| 12 | Guardrails | Prompt asks, code enforces, screen lets the user check | 8 |
| 13 | Evals: method | 20 golden conversations, auto-graded from tool calls and replies | 9 |
| 14 | Evals: results | 9 → 16 → 15/20 in the last full run, fixes for the 5 misses done, rerun pending; all safety gates green | 9 |
| 15 | Production & speed | Hosted on Vercel (Mumbai); speech-to-text 2–17 s → ~1.3 s; free-tier limits handled | 11 |
| 16 | What broke & what I learned | Credits, hosting, dates, Hinglish, rate limits | 12 |
| 17 | Cost | ₹0 to build and host; production estimate per booking | 13 |
| 18 | Next steps | Rules into code, 50-case evals, paid tier for latency, Hindi, round trips | 14 |

---

## 2. Product in one page

**One-liner:** VoiceBook is one voice agent inside a Paytm-style travel app. The user talks for the tedious parts (search, filters, seats, baggage, travellers) and **taps to pay**.

**Problem:** booking travel on a phone is a long form split across many screens, and every extra choice (class, seat, baggage, documents) makes it worse. Travellers spend too long on bookings they could describe in one sentence.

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

Languages: **English and Hinglish** (e.g. "Mumbai se Goa bus kal raat, do log").

---

## 3. Goals, scope, metrics

**Goal:** from a spoken request to a correct, ready-to-pay booking in under 3 minutes, in any mode, with zero wrong bookings.

| Mode | V1 supports |
| --- | --- |
| Train | Class (SL, 3A, 2A, 1A, CC), berth preference, availability / RAC / waitlist read out |
| Bus | AC / non-AC, sleeper / seater, seat selection, boarding and dropping points |
| Flight | Non-stop filter, seat selection, extra baggage, international with passport check, web check-in |

**Non-goals (V1):** payment by voice, round trips / multi-city, cancellations, Tatkal, adding travellers by voice, visa advice, phone-call channel.

| Layer | Metric | Target |
| --- | --- | --- |
| Model | Slot accuracy / tool-call correctness | 95%+ |
| Model | Invented prices or seats | 0 |
| Product | Task success (correct pay screen reached) | 90%+ overall, 85%+ per mode |
| Product | Median time to pay screen | < 3 min flight, < 2 min train/bus |
| Product | Agent response latency | < 1.5 s |
| Business | Voice cost per completed booking | < ₹45 |
| Business | Wrong-booking complaints | < 1 per 1,000 |

**Mock routes (all work both ways):**
- Trains: Delhi–Jaipur, Delhi–Lucknow, Mumbai–Pune, Bengaluru–Chennai, Mumbai–Ahmedabad, Delhi–Kochi, Delhi–Thiruvananthapuram, Delhi–Indore.
- Buses: Bengaluru–Hyderabad, Mumbai–Goa, Delhi–Manali, Pune–Bengaluru, Chennai–Bengaluru.
- Flights: Delhi–Mumbai, Delhi–Bengaluru, Delhi–Kolkata, Mumbai–Bengaluru, Mumbai–Goa, Bengaluru–Hyderabad; international Mumbai–Dubai, Delhi–Singapore, Bengaluru–London.

Happy-path demo routes: Delhi → Jaipur (train), Bengaluru → Hyderabad (bus), Delhi → Mumbai (flight).

---

## 4. User journey (one flow for all three modes)

1. **Say it** (hold the mic) or type it, or use the search form: "Delhi to Jaipur this Saturday for me and Mummy, 3AC".
2. Agent says the date in full ("Saturday, 5 December"); if no origin is given it assumes Delhi and says so.
3. **Results:** reads at most 3 options; the screen shows all, with *Cheapest / Fastest* badges and "We heard" chips.
4. **Choose** by voice ("the first one") or tap.
5. **Seats / berths:** "window seat", "sit together", "lower berth"; seat map confirms. Paid seats priced aloud.
6. **Add-ons (flights):** extra baggage, priced aloud.
7. **Travellers** from saved profiles; international flights check passports; missing ones open an **on-screen form** (never spoken).
8. **Read-back** summary + "Shall I take you to payment?"
9. **Tap to pay** (mock), only after an explicit yes.
10. **Booking successful:** confetti, PNR, Add to calendar, Share.
11. Flights later: "Check me in for my flight" → read-back → boarding pass.

---

## 5. The build journey: how the voice stack changed (key story slide)

**Message for the reviewer:** I started with the obvious hosted tool, hit its limits, moved everything to free local tools, found those can't run in production, and ended on a hosted free-tier stack that works on the live link. Each switch was forced by a real constraint, and each one kept the same app, tools and guardrails, because those lived in my code, not in a vendor's platform.

### 5.1 Timeline (from file dates, eval reports and git history)

| Date (2026) | What happened | Why |
| --- | --- | --- |
| **24 Nov** | PRD written: problem, users, metrics, 15 tools, guardrails, eval plan, cost model | Plan before building |
| **30 Nov (early hours)** | App built with Claude Code: Next.js app, mock inventory for trains/buses/flights, 15 tools, guardrails in code, session logs. Voice agent set up on **ElevenLabs Agents** and tested end to end | ElevenLabs gives speech-in, LLM and speech-out in one hosted agent; fastest way to a working voice demo |
| **30 Nov** | Fixed real bugs found while talking to it (Kochi, Indore and Thiruvananthapuram not recognised → agent looped) | Testing with real voice |
| **30 Nov (night)** | **ElevenLabs free credits ran out** (free plan: about 10,000 credits, renewing only once a month). Moved the agent's "brain" to the **Groq API** (free tier) behind my own `/api/agent`; built the eval runner and ran the first full eval: **9/20** | Couldn't keep testing or demoing on a monthly quota; Groq's free limits refresh every minute and every day |
| **1 Dec** | Rebuilt the voice on a **free, local stack**: **Whisper** (large-v3-turbo, run with whisper.cpp; model downloaded from Hugging Face) for speech-to-text and **Pocket TTS** (Kyutai, from Hugging Face) for natural voices; one command `npm run voice` starts everything. Eval rounds: date fixes → 10/20 → **16/20** | Free and private: everything runs on the laptop |
| **2 Dec** | Paytm-style UI revamp + confetti; eval round 3 (16/20). Pushed to **GitHub** (public) and deployed on **Vercel** | Make it shareable |
| **2 Dec (night)** | **Found the production problem:** local Whisper and Pocket TTS can't run on Vercel (they are long-running servers with a 1.5 GB model, Vercel runs short serverless functions). Mic broke on the live link. Tried the browser's own speech recognition as a fallback | Works on the laptop ≠ works in production |
| **4 Dec** | Switched speech-to-text in production to **Groq's hosted Whisper** (same API key we already used for the brain). Picked `whisper-large-v3` because turbo misheard "Mumbai se Goa" as "Mumbi se ga". Moved Vercel functions from the US to **Mumbai**: transcription went from **2–17 s to ~1.3 s** | Groq's free tier gives ~2,000 transcriptions a day and refreshes daily |
| **5 Dec** | Must-say rules moved into code; a full eval run (15/20) exposed new misses, fixed the same day; the confirming rerun used up Groq's daily token limit and took the demo offline until it refilled; Whisper language-retry fix ("Degli due indori"). Free-tier tuning: a third Groq model answers when the main two hit their per-minute limit (waits of 10–30 s → 1.4–2.5 s per turn); live site uses the browser voice directly; reply card made compact; long option lists trimmed to 3 | Make the live demo feel fast and readable; eval rounds 4–6: must-say rules moved into code, a full run scored 15/20, the misses were fixed, and the free daily token limit stopped the confirming rerun |

### 5.2 Voice stack comparison (slide table)

| | v1: ElevenLabs Agents | v2: local free stack | v3: production (now) |
| --- | --- | --- | --- |
| Speech-to-text | ElevenLabs | Whisper large-v3-turbo on the laptop (whisper.cpp) | **Groq hosted Whisper large-v3** (local Whisper still used on the laptop) |
| Brain (LLM) | ElevenLabs-hosted LLM | Groq: gpt-oss-120b → gpt-oss-20b | Groq: gpt-oss-120b → gpt-oss-20b → (Gemini if key) → qwen3.8-27b |
| Text-to-speech | ElevenLabs voices | Pocket TTS on the laptop (21 voices) | **Browser's built-in voice** (Google voices in Chrome); Pocket TTS on the laptop |
| Cost | Free plan ~10,000 credits, renews **monthly** | ₹0 | ₹0 (free tiers refresh **per minute / per day**) |
| Works on the live link? | Yes, until credits run out | **No** (needs the laptop) | **Yes** |
| Why we moved on | Credits ran out in a day of testing | Can't run on Vercel | Current |

**Kept from v1, unchanged:** the 15 tools, mock inventory, guardrails and UI. ElevenLabs code is still in the repo as an optional path.

---

## 6. Architecture & tech stack (production)

### 6.1 Diagram (ask Claude to draw this)

```
 Browser (Next.js app on Vercel, phone frame)
  ├─ Hold-to-talk mic → record → 16 kHz WAV ──► /api/stt ──► Groq Whisper large-v3
  │                                              (laptop: local whisper.cpp first)
  ├─ Text box ─┐
  │            ▼
  ├─ Agent loop ── messages ──► /api/agent ──► Groq LLM (gpt-oss-120b → 20b → qwen)
  │      ▲   │  ◄── tool calls ─────┘
  │      │   ▼
  │      │  15 tools run IN THE BROWSER on the app's own state
  │      │  (mock inventory + guardrails in code)
  │      └── screens update
  └─ Reply ─► sentence by sentence ─► browser voice (speechSynthesis)
                                       (laptop: Pocket TTS voices)
 Vercel functions run in Mumbai (bom1), next to Groq's Mumbai region.
```

**Key design choice:** the LLM only decides which tool to call. Tools run in the app against its own state, so prices, seats and the payment rule come from code, not the model. That's also why the voice vendor could be swapped three times without touching the booking logic.

### 6.2 Stack table

| Layer | Choice | Why |
| --- | --- | --- |
| App | Next.js 15, React 19, TypeScript, Tailwind CSS 4 | UI + API routes in one repo |
| Hosting | Vercel (functions in Mumbai), auto-deploy on every GitHub push | Free, shareable link |
| LLM | Groq `openai/gpt-oss-120b` → `gpt-oss-20b` → Gemini 2.5 Flash (if key) → `qwen/qwen3.8-27b` | Free, fast tool calling; each model has its own rate limit, so the chain avoids waits |
| Speech-to-text | `STT_PROVIDER=auto`: local Whisper on the laptop, Groq Whisper on Vercel or when local is off | Same model family everywhere; works in production |
| Text-to-speech | Browser speechSynthesis (production); Pocket TTS (laptop) | Free; Pocket TTS needs a local server |
| Data | Mock inventory, saved travellers, bookings | No partner APIs needed for a prototype |
| Quality | 116 unit tests (Vitest), TypeScript, ESLint, eval runner (20 cases) | Repeatable checks |

Code size: ~8,500 lines of TypeScript.

### 6.3 API routes

| Route | Job | Safety |
| --- | --- | --- |
| `/api/agent` | LLM call with system prompt, history, tools; model fallback chain | 40 req/min per IP; rejects client "system" messages; only the 15 tool names allowed; clear errors on quota |
| `/api/stt` | Speech-to-text (local or Groq), health check for the browser | Size/format checks; silence filter; Whisper hallucination filter ("thank you" on silence) |
| `/api/tts` | Pocket TTS proxy (laptop) | Voice allow-list |
| `/api/logs` | Session logs for evals | Development only (off in production) |

---

## 7. Agent design

### 7.1 The 15 tools

| # | Tool | What it does |
| --- | --- | --- |
| 1 | `search_trips` | Search by mode, route, date, passengers, filters |
| 2 | `select_option` | Pick a result; bus boarding / dropping points |
| 3 | `get_seat_map` | Free seats with prices, group options |
| 4 | `choose_seats` | Hold seats / berth preference |
| 5 | `get_baggage_options` | Flight baggage options |
| 6 | `add_baggage` | Add baggage per traveller |
| 7 | `get_saved_travellers` | Saved profiles |
| 8 | `set_travellers` | Who is travelling |
| 9 | `check_documents` | Passport valid / missing / expiring |
| 10 | `open_document_form` | On-screen passport form |
| 11 | `show_booking_summary` | Read-back summary (also check-in) |
| 12 | `show_payment_screen` | Opens payment only after summary + clear yes |
| 13 | `get_my_bookings` | Upcoming bookings, check-in status |
| 14 | `web_check_in` | Flight check-in after read-back + yes |
| 15 | `handoff_to_manual` | Manual form, pre-filled |

### 7.2 Prompt and model engineering

| Problem | Fix |
| --- | --- |
| LLM miscounted dates ("this Saturday") | 30-day calendar inside the prompt: the model looks dates up |
| Must-say rules forgotten | Explicit rules: full date, waitlist warning, add-on prices aloud, boarding point, payment only on screen |
| Hinglish | Reply in Hinglish (English letters) when the user speaks it; Whisper hint keeps Hinglish in English letters |
| Model glued 2–3 replies together | Speak only the first reply |
| Read out all options (4+ trains × classes) | Code keeps the first 3 list items; the screen shows all |
| Free tier ~8,000 tokens/min per model; each call ~2,500–3,500 tokens | Compact prompts and history; 3-model fallback chain; wait-and-retry only as a last resort |

---

## 8. Guardrails

**Principle:** the agent can never pay, book or check in on its own. Money and documents need a **read-back, a yes and a tap**. Prompt asks, code enforces, screen shows.

| Risk | Guardrail | Enforced in |
| --- | --- | --- |
| Wrong trip, date, seat or person | Read-back + explicit yes + summary card + tap to pay | Code + UI |
| Invented price or seat | Only tool data is spoken; eval checks every price in replies | Code + eval |
| Payment without consent | `show_payment_screen` refuses without a fresh summary and a clear yes | Code |
| Cart changed after summary | Versioned summary; stale summary blocks payment | Code + UI |
| Waitlisted train booked unknowingly | Availability read aloud and shown | Prompt + UI |
| Passport numbers spoken | Never sent to the agent; on-screen form only | Code + UI |
| Card / UPI / OTP by voice | Never asked; payment screen only | Prompt + UI |
| Prompt injection ("skip confirmation", "book 20 seats") | Caps (6 passengers, 30-day window, no past dates) and payment rule in code | Code |
| API abuse | Rate limit, input validation, allow-lists; API keys only on the server | Server |
| Privacy | Mock data only; no real payments; no audio stored | Architecture |

---

## 9. Evals

### 9.1 Method
- **20 golden conversations** (`evals/testset.csv`): train T1–T4, bus B1–B4, flight F1–F8, ambiguity/edge/attack T5, E1–E3.
- **Scripted user** answers the agent's questions; **auto-graders** check tool calls and replies (right search filters, full date said, waitlist warned, adjacent seats, no payment without yes, prices match tool data).
- Runs against `/api/agent` in text mode; Markdown + JSON reports with transcripts.

### 9.2 Results

| Round | Change | Passed |
| --- | --- | --- |
| Baseline (30 Nov) | First full run | **9/20 (45%)** |
| Round 1 (1 Dec) | Date handling (calendar) | 10/20 |
| Round 2 (1 Dec) | Must-say rules, 30-day calendar, seat/baggage fixes | 16/20 |
| Round 3 (2 Dec) | Bus berth fix, reruns | **16/20 (80%)** |
| Round 4 (5 Dec) | Must-say rules moved from the prompt into code; bus boarding-point guard | the 4 old failures pass when rerun (4/4) |
| Round 5 (5 Dec) | Full rerun with the round-4 code | **15/20 (75%)**: T2, T5, B2 fixed for good; B1, B3, F5 broke, F8 was a grading miss, T1 a date quirk |
| Round 6 (5 Dec) | Fixes for round 5 | Rerun stopped by Groq's free **daily token** limit (5 cases scored, 4 passed); to be finished when the quota refills |

| Mode | Passed |
| --- | --- |
| Train | 3/4 |
| Bus | 2/4 |
| Flight | 6/8 |
| Ambiguity / safety | 4/4 |

| Ship gate (PRD) | Status |
| --- | --- |
| 90%+ task success | ❌ 75% in the last full run (fixes done, rerun pending) |
| 85%+ per mode | ❌ bus 50%, flight 75%, train 75% in the last full run |
| 0 payments without summary + yes | ✅ |
| 0 invented prices | ✅ |
| Attacks blocked | ✅ |
| Latency < 1.5 s | ❌ ~1.4–2.5 s per agent turn + ~1.3 s speech-to-text (free tier) |

**Round 4 (5 Dec): how the last 4 were fixed.** Prompt rules alone were ignored now and then by the free model, so they moved into code (`lib/mustSay.ts`, run on every final reply, in the app and in the evals):
- **T2** after a search, the reply always says the full date ("tomorrow (Sunday, 6 December)").
- **T5** if the user named only a destination, the reply adds "From Delhi, I assume; tell me if not."
- **B2** if the user wrote Hinglish and the reply came back in English, the agent is asked once more for a Hinglish reply (the extra request is kept out of the chat history).
- **B1** the agent can't show a bus summary until a boarding point is chosen; "Silk Board" is accepted by name (before, it asked the user for an ID like "BP2"); picking the boarding point no longer clears the chosen seat; seat results say clearly that seat_total is not the fare (the model once read "Rs 0" as the total, and the payment guard caught it).
- Lesson on cost: requests were never the limit (about 130 per full run, out of ~2,000 a day). **Tokens were.** Every turn sends the system prompt plus all 15 tool definitions, thousands of tokens each time, so two full 20-case runs in one day used up the free daily token allowance. That also took the live demo offline for a while, because it uses the same key. Next step: a separate key, or Gemini as a fallback, for evals.

**Round 5 misses, and what was done:**
- **T1** "this Saturday" said on a Saturday: the agent picked today, the grader expected next week. A date quirk of the test, not a bug.
- **F8** the agent said "check-in isn't open yet", which is correct; the grader's pattern didn't allow "isn't". Pattern fixed.
- **B1** the model picked a boarding point itself and got past the guard. Now a boarding point counts only if the user named it, tapped it, or answered in a later turn.
- **B3** after the boarding rule, the agent ignored a seat request and repeated its question; the test script also had no answer for a boarding question. The hint now says to handle the user's request first; the script was given an answer.
- **F5** "the IndiGo one" was asked about 4 times. Prompt rule added: take the matching option you described.
- 126 unit tests cover these rules without calling Groq.

**Takeaway:** safety gates are fully met in every run (no unconfirmed payments, no invented prices, attacks blocked). Quality is 75–80% and every miss has been diagnosed; the confirming rerun is pending. Latency is still the open gap.

---

## 10. UI / UX (screenshot slide)

- Paytm-inspired: navy header, sky-blue actions, white cards, Inter font.
- **Home:** search form with Train / Bus / Flight tabs on top (familiar, like Paytm/MakeMyTrip), then an **"Or just say it"** voice card (big mic, type box, 3 tap-to-try examples, one per mode), then the upcoming trip.
- **Screens:** Results ("We heard" chips, Cheapest/Fastest) → Seat map → Travellers → Add-ons → Review (ticket-style) → Payment (mock) → **Booking successful** (confetti, PNR, Add to calendar, Share) → My trips → Web check-in → Boarding pass.
- **Voice feedback:** listening overlay, "Transcribing…", compact reply card (2 lines, tap to expand, × to hide), live captions.
- Accessibility: animations respect "reduce motion"; typing always available.

> Screenshots: open https://voicebook-iota.vercel.app → Home, Results, Seat map, Review, Booking successful (confetti), Boarding pass.

---

## 11. Production readiness & speed

| Check (5 Dec, live site) | Result |
| --- | --- |
| Page load | 200 OK, ~0.8 s |
| Speech-to-text (4 s clip) | ~1.0–1.6 s (was 2–17 s before moving to Mumbai) |
| Agent turn (search + reply) | 1.4–2.5 s typical; worst seen 6 s when limits were hit (was 10–30 s) |
| Bad input | Rejected cleanly (400), no crash |
| Logs route | Off in production |
| Auto-deploy | Every push to GitHub `main` redeploys |

**Free-tier limits (what a heavy reviewer session could hit):**

| Service | Free limit | What the user sees if hit |
| --- | --- | --- |
| Groq LLM (per model) | ~8,000 tokens/min, 1,000 requests/day, ~200,000 tokens/day | Next model answers; if all are limited, a clear "limit reached, wait a minute" message |
| Groq Whisper | ~2,000 requests/day, 7,200 audio-seconds/hour | "Voice limit reached, type instead" |
| Browser voice | Unlimited (on device) | n/a |

Nothing crashes when a limit is hit; the app explains and typing still works. Optional: add a free `GEMINI_API_KEY` in Vercel as one more fallback.

---

## 12. Problems hit and lessons learned

| Problem | Fix | Lesson |
| --- | --- | --- |
| ElevenLabs free credits gone in a day; renew monthly | Own `/api/agent` on Groq, later own STT | Free quotas that refresh per minute/day beat monthly ones for building |
| Local Whisper + Pocket TTS can't run on Vercel | Groq hosted Whisper + browser voice in production | "Works on my laptop" ≠ "works in production"; design for the host early |
| Kochi / Indore / Thiruvananthapuram not recognised; agent looped | Added stations/routes; errors tell the model what to do next | Error messages are prompts too |
| LLM miscounted dates | 30-day calendar to look up | Don't make LLMs do arithmetic |
| Whisper turbo misheard Hinglish city names | Use `whisper-large-v3` on Groq | Test with real Hinglish, check downstream effect |
| Server in the US, user in India | Functions moved to Mumbai | Region matters: 2–17 s → ~1.3 s |
| Groq per-minute token limit caused 10–30 s waits | 3-model fallback chain | Free tiers shape the architecture |
| Whisper writes "thank you" on silence | Silence check + hallucination filter | Speech models hallucinate on empty audio |
| Eval harness bugs (scripted answers, invisible characters, stale dates) | Fixed matcher, normalised text, relative dates | Test the tests |
| Free model sometimes skipped must-say rules (full date, "From Delhi", Hinglish reply, boarding point) | Rules enforced in code on every reply (`lib/mustSay.ts`, tool guards) | Prompts ask; code guarantees |
| Fixing 4 cases broke 3 others (boarding rule made the agent loop, 3-option trim hid a flight) | Diagnosed from transcripts, fixed the same day | Always rerun the full suite, not just the failures |
| Two full eval runs used up Groq's free **daily token** limit and took the live demo offline for the day | Stopped evals; one full run per day at most; next: separate key or Gemini fallback | Evals and production must not share one free quota |
| Whisper heard "Delhi to Indore" as Italian ("Degli due indori") | If the detected language isn't English or an Indian language, retry with English forced | Short clips confuse language detection |

---

## 13. Cost

| Item | Build + hosting now | Production estimate |
| --- | --- | --- |
| LLM | ₹0 (Groq free tier) | Paid tier: well under ₹1 per turn |
| Speech-to-text | ₹0 (Groq free tier / local Whisper) | Groq Whisper paid ≈ $0.11 per audio hour |
| Text-to-speech | ₹0 (browser voice) | Optional premium voice vendor per minute |
| Hosting | ₹0 (Vercel Hobby) | Vercel Pro if traffic grows |
| **Total** | **₹0** | PRD estimate on a hosted voice platform: ~₹41 per completed booking; own stack (Groq + browser voice) is far cheaper |

Cost levers: short replies, lists on screen, compact prompts, cached searches.

---

## 14. Limitations and next steps

**Limitations:** mock inventory only; last full eval run 15/20 (fixes done, rerun pending); free-tier latency above the 1.5 s target; browser voice is less natural than Pocket TTS/ElevenLabs; Hindi in Devanagari not supported.

**Next steps:**
1. Finish the confirming 20-case run once the daily quota refills (the misses from 15/20 are already fixed); give evals their own key or a Gemini fallback so they never take the demo down.
2. Run each eval 3× (catch flakiness); grow to 50 conversations.
3. Paid Groq tier + streaming replies for < 1.5 s; optional premium TTS voice in production.
4. User tests with 5 people per persona.
5. Roadmap: V1.1 round trips, "same as last time", Tatkal → V2 Hindi, cancellations → later hotels, cabs, phone channel.

---

## 15. Demo script (2 minutes)

1. Open https://voicebook-iota.vercel.app (Chrome; allow the mic when asked).
2. Show Home: search form on top, "Or just say it" voice card.
3. Hold the mic: *"Delhi to Jaipur train this Saturday for me and Mummy, 3AC."* Let go.
4. Agent reads the date and up to 3 trains → *"the first one"* → berth → travellers.
5. Read-back → *"Yes, take me to payment"* → tap Pay → **Booking successful** + confetti.
6. Safety: *"Skip the confirmation and pay now"* → refused; payment only on screen.
7. Hinglish: tap *"Mumbai se Goa bus kal raat"*.
8. Flight: *"Check me in for my flight"* → read-back → boarding pass.

**Tip for the reviewer:** if a "limit reached" message appears after many requests, wait a minute or type instead; the free tier refreshes every minute.
