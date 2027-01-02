// GET  /api/backup?state=1          → { due: "YYYY-MM" | "", months: { [YYYY-MM]: doneAt } }
// GET  /api/backup?month=YYYY-MM    → everything of that month as plain rows (customers, ledger, jobs)
// POST /api/backup { done: "YYYY-MM" } → remember that month's file was downloaded
// =============================================================
// Monthly backup. Board text lives 45 days and then goes; the ledger and stats stay, but one file
// per month — every customer of every day, the agents' accounts, the long-stay jobs — is what the
// business keeps outside this system (Google Drive). The page /backup builds the .xlsx from this.
// The reminder (`due`) starts on the 1st for the month just ended and stops once that file is taken.
// Database store only: on the Blob store the boards are cleared weekly, so a month cannot be complete.
import { NextRequest, NextResponse } from "next/server";
import { blobGetJson, blobPut } from "@/lib/blob";
import { supabaseOn } from "@/lib/store-supabase";
import { collectMonth } from "@/lib/backup/data";
import { driveStatus } from "@/lib/backup/drive";

export const runtime = "nodejs";
export const maxDuration = 120;

const STATE = "backup/state.json";
const FIRST_MONTH = "2026-11";   // the first month this system holds board data for — nothing to remind about before it
type State = { months: Record<string, string>; drive?: Record<string, string> };
const bkkNow = () => new Date(Date.now() + 7 * 3600 * 1000);
const prevMonth = () => { const n = bkkNow(); const d = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - 1, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const safeMonth = (m: unknown) => (typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : null);

export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const state = (await blobGetJson<State>(STATE)) ?? { months: {} };
    if (q.get("state") === "1") {
      const last = prevMonth();
      return NextResponse.json({ due: supabaseOn() && last >= FIRST_MONTH && !state.months[last] && !state.drive?.[last] ? last : "", last, months: state.months, drive: state.drive ?? {}, google: await driveStatus(), ready: supabaseOn() }, { headers: { "Cache-Control": "no-store" } });
    }
    const month = safeMonth(q.get("month"));
    if (!month) return NextResponse.json({ error: "month=YYYY-MM required" }, { status: 400 });
    const d = await collectMonth(month);
    return NextResponse.json({ ...d, doneAt: state.months[month] ?? "" }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "backup failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { done?: string };
    const month = safeMonth(body.done);
    if (!month) return NextResponse.json({ error: "done=YYYY-MM required" }, { status: 400 });
    const state = (await blobGetJson<State>(STATE)) ?? { months: {} };
    state.months[month] = new Date().toISOString();
    await blobPut(STATE, JSON.stringify(state), "application/json");
    return NextResponse.json({ ok: true, months: state.months }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "backup failed" }, { status: 500 });
  }
}
