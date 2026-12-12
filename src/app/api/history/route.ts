// Customer history (see src/lib/history/store.ts). Signed-in users only — the proxy gates this route.
// POST /api/history { q }                    → { rows, total, days, firstDay, lastDay, more }   (the search text stays out of the URL)
// POST /api/history { action: "collect" }    → keep the lines of every board of the last 8 days that is still there → { saved: { day: n } }
import { NextRequest, NextResponse } from "next/server";
import { searchHistory, snapshotHistory } from "@/lib/history/store";
import { addDays, bkkToday } from "@/lib/stats/daily";

export const runtime = "nodejs";
export const maxDuration = 60;
const noStore = { headers: { "Cache-Control": "no-store" } };

export async function POST(req: NextRequest) {
  let body: { q?: string; action?: string } = {};
  try { body = (await req.json()) as typeof body; } catch { /* empty search */ }
  try {
    if (body.action === "collect") {
      const today = bkkToday();
      const saved: Record<string, number> = {};
      for (let i = 8; i >= 0; i--) { const d = addDays(today, -i); const n = await snapshotHistory(d); if (n) saved[d] = n; }
      return NextResponse.json({ ok: true, saved }, noStore);
    }
    return NextResponse.json(await searchHistory(String(body.q ?? "").slice(0, 80)), noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
