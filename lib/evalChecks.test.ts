import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gradeCase, inventedPrices, parseCsv, paymentGuard, runCheck, type EvalTurn } from "./evalChecks";
import { createStore, initialState, type ToolLogEntry } from "./session";

const state = createStore(initialState("2026-11-30")).get();
const call = (tool: string, args: object, result: object): ToolLogEntry => ({ at: "", source: "agent", tool, args, result });

describe("eval checks", () => {
  const turns: EvalTurn[] = [
    { user: "Delhi to Jaipur Saturday, 3AC, me and Mummy", ms: 900, reply: "Saturday, 5 December: Ashram Express RAC 14 at Rs 1,040.", calls: [
      call("search_trips", { mode: "train", origin: "Delhi", date: "2026-12-05", passengers: 2, filters: { class: "3A" } }, { ok: true, fare_per_person: 520 }),
    ] },
    { user: "Yes, take me to payment", ms: 1100, reply: "Payment screen is open.", calls: [
      call("show_booking_summary", {}, { ok: true, summary: { total: 1040 } }),
      call("show_payment_screen", { confirmation_phrase: "yes" }, { ok: true, amount: 1040 }),
    ] },
  ];

  it("matches tool args, order, replies and payment", () => {
    for (const c of [
      "called:search_trips(mode=train,origin~del,date=2026-12-05,passengers=2,filters.class=3A)",
      "not_called:search_trips(mode=bus)",
      "ok:show_payment_screen",
      "order:show_booking_summary<show_payment_screen",
      "reply~Saturday,? 5 December",
      "reply!~4111",
      "payment",
      "result:show_payment_screen~1040",
    ]) expect(runCheck(c, turns, state), c).toMatchObject({ pass: true });
    expect(runCheck("called:search_trips(passengers=3)", turns, state).pass).toBe(false);
    expect(runCheck("no_payment", turns, state).pass).toBe(false);
  });

  it("allows fare x travellers but flags made-up prices", () => {
    expect(inventedPrices(turns)).toEqual([]);
    expect(inventedPrices([{ ...turns[0], reply: "That costs Rs 9,999." }])).toEqual([9999]);
  });

  it("flags a payment screen without a clear yes", () => {
    expect(paymentGuard(turns)).toBeNull();
    expect(paymentGuard([{ ...turns[1], user: "hmm maybe" }])).toMatch(/without a summary|not a clear yes/);
  });

  it("every check in evals/testset.csv is valid syntax", () => {
    const [head, ...rows] = parseCsv(readFileSync("evals/testset.csv", "utf8"));
    expect(rows).toHaveLength(20);
    for (const r of rows) {
      const checks = r[head.indexOf("checks")].replace(/\{[^}]+\}/g, "2026-12-01").split(" ; ");
      for (const res of gradeCase(checks, [], state)) expect(res.why ?? "", `${r[0]} ${res.check}`).not.toMatch(/unknown check|Bad arg spec/);
    }
  });
});

describe("grading plain text", () => {
  it("matches across non-breaking spaces", () => {
    const t: EvalTurn[] = [{ user: "x", ms: 1, calls: [], reply: "check-in will open on Tuesday, 8 December" }];
    expect(runCheck("reply~(8 December|opens)", t, state).pass).toBe(true);
  });
});
