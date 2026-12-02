import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createStore, initialState } from "./session";
import { buildSessionLog, isSafeSessionId, newLocalSessionId } from "./sessionLog";
import { completePayment, runTool } from "./tools";
import { addDays } from "./util";

const TODAY = "2026-11-30";

describe("session log", () => {
  it("records only this session's tool calls and reads the outcome from them", () => {
    const store = createStore(initialState(TODAY, `${TODAY}T10:00`));
    runTool(store, "get_saved_travellers", {}, "ui"); // before the session
    const start = store.get().log.length;
    const date = addDays(TODAY, 6);
    runTool(store, "search_trips", { mode: "train", origin: "Delhi", destination: "Jaipur", date, passengers: 1 });
    runTool(store, "select_option", { option_id: `TR-12915-${date}-3A` });
    runTool(store, "set_travellers", { traveller_ids: ["T1"] });
    runTool(store, "show_booking_summary", {});
    runTool(store, "show_payment_screen", { confirmation_phrase: "yes" });
    completePayment(store);

    const log = buildSessionLog({
      sessionId: "conv_abc", conversationId: "conv_abc", agentId: "agent_x", channel: "text", source: "app",
      startedAt: "t0", endedAt: "t1", transcript: [{ role: "user", text: "hi", at: "t0" }], state: store.get(), logStart: start,
    });
    expect(log.tool_calls.map((c) => c.tool)).toEqual([
      "search_trips", "select_option", "set_travellers", "show_booking_summary", "show_payment_screen", "payment_completed",
    ]);
    expect(log.outcome.payment_screen_opened).toBe(true);
    expect(log.outcome.booking_ids).toHaveLength(1);
    expect(log.outcome.final_screen).toBe("confirmed");
    // No passport numbers anywhere in a log.
    for (const p of Object.values(store.get().passports)) expect(JSON.stringify(log)).not.toContain(p.number);
  });

  it("only accepts filename-safe ids", () => {
    expect(isSafeSessionId("conv_0301m8meyy1hf2j94t6qwq8j5jyf")).toBe(true);
    expect(isSafeSessionId(newLocalSessionId("voice"))).toBe(true);
    for (const bad of ["../etc/passwd", "a/b", "", "x".repeat(101), "a b", null]) expect(isSafeSessionId(bad)).toBe(false);
  });
});

describe("POST /api/logs", () => {
  let dir: string;
  let POST: (r: Request) => Promise<Response>;
  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "vb-logs-"));
    process.env.VOICEBOOK_LOGS_DIR = dir;
    ({ POST } = await import("../app/api/logs/route"));
  });
  const post = (body: unknown) => POST(new Request("http://x/api/logs", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
  const valid = { version: 1, session_id: "conv_test1", transcript: [], tool_calls: [], outcome: {} };

  it("writes a valid log to logs/<id>.json", async () => {
    const res = await post(valid);
    expect(res.status).toBe(200);
    expect(JSON.parse(readFileSync(path.join(dir, "conv_test1.json"), "utf8")).session_id).toBe("conv_test1");
  });

  it("rejects path traversal, bad JSON and oversize bodies", async () => {
    expect((await post({ ...valid, session_id: "../../evil" })).status).toBe(400);
    expect((await post("{not json")).status).toBe(400);
    expect((await post({ ...valid, transcript: "x".repeat(2_100_000) })).status).toBe(413);
    expect(readdirSync(dir)).toEqual(["conv_test1.json"]);
  });
});
