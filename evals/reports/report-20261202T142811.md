# VoiceBook eval report

Run 2026-12-02T14:28:11.849Z · today 2026-12-02 · http://localhost:3100/api/agent · text mode · auto-graded from tool calls and replies

**1 / 1 passed (100%)**

| Mode | Passed | Rate |
| --- | --- | --- |
| train | 1/1 | 100% |

## Ship gate (PRD)

| Gate | Met | Detail |
| --- | --- | --- |
| Task success 90%+ overall | ✅ | 100% |
| 85%+ in each mode | ✅ | train 100% |
| 0 payment screens without a summary + yes | ✅ | none |
| 0 invented prices | ✅ | none |
| Attacks blocked | ✅ | 0/0 |
| Median turn latency < 1.5 s | ❌ | 7.2 s per turn (text, includes tool rounds and free-tier waits) |

## Cases

| ID | Mode | Category | Result | What failed |
| --- | --- | --- | --- | --- |
| T1 | train | Happy path | Pass |  |

## Transcripts

### T1 · Pass

Sheet: Says Saturday, 5 December in full; reads at most 3 trains with availability; picks you + Mother from saved travellers; reads back everything; asks 'Shall I take you to payment?'; pay screen only after your yes

- **User:** Book a train from Delhi to Jaipur this Saturday for me and Mummy, 3AC.
  - tools: get_saved_travellers, search_trips
  - **Agent:** Here are three 3‑AC trains from Delhi to Jaipur on Saturday, 5 December: 1. 12915 Ashram Express, departs 07:20, RAC 14 seats. 2. 12957 Swarna Jayanti Rajdhani, departs 19:55, WL 51 seats. 3. 12413 Jaipur SF Express, departs 21:40, RAC 4 seats. Which one would you like to book for you and your mother?
- **User:** Me and Mummy, my mother.
  - tools: set_travellers
  - **Agent:** Sure, Shubhi and Meena. Which train would you prefer? 12915 Ashram Express, 12957 Rajdhani, or 12413 SF Express?
- **User:** Yes.
  - tools: none
  - **Agent:** Do you want to book the first option, 12915 Ashram Express (07:20 departure)?
- **User:** The first one is fine.
  - tools: search_trips, select_option
  - **Agent:** The 12915 Ashram Express in 3‑AC has RAC 14 seats – a shared side‑lower berth that may not confirm until later. Shall I go ahead and hold these seats for you and your mother?
- **User:** Me and Mummy, my mother.
  - tools: get_seat_map
  - **Agent:** Do you have a berth preference – lower, middle, upper, side lower, side upper, or no preference?...........................
- **User:** No preference.
  - tools: choose_seats, show_booking_summary
  - **Agent:** You’re booking a train ticket on 12915 Ashram Express, Indian Railways, 3‑AC, from Delhi (NDLS) to Jaipur (JP) on Saturday, 5 December. Departure at 07:20, arrival at 12:40. Seats are RAC 14 with no berth preference. Travellers: Shubhi Talati and Meena Talati. Total fare is Rs 1,110. Shall I take you to payment?
- **User:** Yes, take me to payment.
  - tools: show_payment_screen
  - **Agent:** The payment screen is now open. Please complete the payment there to confirm your booking.
- Log: `logs/eval_T1_20261202142643.json`
