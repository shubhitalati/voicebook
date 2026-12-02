# ElevenLabs agent setup (VoiceBook)

The agent lives in the ElevenLabs dashboard. This file records the contract the app expects.
The app adapts these schemas in `lib/agentTools.ts`.

- **Agent:** "VoiceBook" (Blank template). Agent ID goes in `.env.local` as `NEXT_PUBLIC_AGENT_ID`.
- **First message:** Hi Shubhi! I'm VoiceBook. Where would you like to go: train, bus or flight?
- **Dynamic variable:** `{{today}}` (the app sends e.g. "Monday, 30 November 2026 (2026-11-30)").
- **Tools:** all 15 are type **Client** with **Wait for response** on. Names must match exactly:
  `search_trips, select_option, get_seat_map, choose_seats, get_baggage_options, add_baggage,
  get_saved_travellers, set_travellers, check_documents, open_document_form, show_booking_summary,
  show_payment_screen, get_my_bookings, web_check_in, handoff_to_manual`

## How the app maps the agent's params

| Agent sends | App does |
| --- | --- |
| `search_trips` flat `stops` (`nonstop` / `1-stop` / `any`), `time_window`, `travel_class`, `bus_type`, `airline`, `operator`, `max_price` | Builds the `filters` object; `any` means no filter; `travel_class` only applies to trains |
| `web_check_in` without a read-back for those travellers | Shows the check-in summary on screen and returns `READ_BACK_REQUIRED`; the agent reads it back and calls again after a yes |
| Anything else | Passed straight to the tool |

## Optional dashboard tweaks

- `search_trips`: add optional `depart_before` and `depart_after` (strings, "HH:MM", 24-hour) with
  descriptions like "Latest departure time, e.g. 10:00 for 'before 10 am'". Needed for eval F2;
  `time_window: morning` alone runs to 12:00.

- `show_booking_summary`: add optional `booking_id` (string) and `traveller_ids` (array of string)
  so the agent can show the check-in read-back directly. Not required: `web_check_in` handles it.
- `select_option`: add optional `boarding_point_id` and `dropping_point_id` (strings) so bus
  boarding and dropping points can be chosen by voice. Without them the first point is used and
  the user can change it on screen.
