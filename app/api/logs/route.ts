// Saves one session log per conversation to /logs/<session_id>.json.
// Local-first: enabled in development, and in production only if VOICEBOOK_LOGS=1
// (Vercel's filesystem is read-only, so production logging needs a real store later).

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { isSafeSessionId, type SessionLog } from "@/lib/sessionLog";

export const runtime = "nodejs";

const MAX_BYTES = 2_000_000;

function logsDir() {
  return process.env.VOICEBOOK_LOGS_DIR ?? path.join(process.cwd(), "logs");
}

function enabled() {
  return process.env.NODE_ENV !== "production" || process.env.VOICEBOOK_LOGS === "1";
}

export async function POST(req: Request) {
  if (!enabled()) return NextResponse.json({ ok: false, error: "LOGS_DISABLED" }, { status: 404 });

  const raw = await req.text();
  if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false, error: "TOO_LARGE" }, { status: 413 });

  let log: SessionLog;
  try {
    log = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "BAD_JSON" }, { status: 400 });
  }
  // The id becomes a filename: allow only safe characters (no "../", no slashes).
  if (!log || log.version !== 1 || !isSafeSessionId(log.session_id) || !Array.isArray(log.transcript) || !Array.isArray(log.tool_calls))
    return NextResponse.json({ ok: false, error: "BAD_LOG" }, { status: 400 });

  const dir = logsDir();
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${log.session_id}.json`);
  await writeFile(file, JSON.stringify(log, null, 2));
  return NextResponse.json({ ok: true, file: `logs/${log.session_id}.json` });
}
