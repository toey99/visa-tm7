// GET /api/cron/stats — nightly (23:30 Bangkok): snapshot yesterday + today and
// backfill any of the last 7 days still missing, before the weekly purge.
// Vercel cron sends "Authorization: Bearer <CRON_SECRET>".
import { NextRequest, NextResponse } from "next/server";
import { addDays, bkkToday, loadDayStats, snapshotDay } from "@/lib/stats/daily";
import { hasHistory, snapshotHistory } from "@/lib/history/store";
import { driveNightly } from "@/lib/backup/drive";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const today = bkkToday();
  const done: string[] = [];
  for (let i = 7; i >= 0; i--) {
    const d = addDays(today, -i);
    // customer history (names + passport numbers, text only): same rhythm, and never emptied by a purged board
    try { if (i <= 1 || !(await hasHistory(d))) await snapshotHistory(d); } catch (e) { console.error("[cron stats] history", d, e); }
    const have = await loadDayStats(d);
    if (have?.final && i > 1) continue;              // old and already frozen
    await snapshotDay(d, i <= 1);                    // today + yesterday always rebuilt (edits land late)
    done.push(d);
  }
  // monthly backup to Google Drive (1st–7th, once connected on /backup) — never lets the snapshots above fail
  let drive = "";
  try { drive = await driveNightly(); } catch (e) { console.error("[cron stats] drive backup", e); drive = `error: ${e instanceof Error ? e.message : e}`; }
  return NextResponse.json({ ok: true, snapshotted: done, drive });
}
