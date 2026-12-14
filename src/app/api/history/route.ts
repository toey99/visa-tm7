// Customer history (see src/lib/history/store.ts). Signed-in users only — the proxy gates this route.
// POST /api/history { q }                    → { rows, total, days, firstDay, lastDay, more }   (the search text stays out of the URL)
// POST /api/history { action: "seen", pps, before }  → { seen: { <passport>: { n, last, lastJob } } }   earlier visits of the people on a board
// POST /api/history { action: "repeat" }  → new vs returning customers, value per customer, who is due back
// POST /api/history { action: "collect" }    → keep the lines of every board of the last 8 days that is still there → { saved: { day: n } }
import { NextRequest, NextResponse } from "next/server";
import { d90Days, repeatReport, searchHistory, seenBefore, snapshotHistory } from "@/lib/history/store";
import { addDays, bkkToday } from "@/lib/stats/daily";

export const runtime = "nodejs";
export const maxDuration = 60;
const noStore = { headers: { "Cache-Control": "no-store" } };

export async function POST(req: NextRequest) {
  let body: { q?: string; action?: string; pps?: string[]; before?: string } = {};
  try { body = (await req.json()) as typeof body; } catch { /* empty search */ }
  try {
    if (body.action === "collect") {
      const today = bkkToday();
      const saved: Record<string, number> = {};
      const days = new Set<string>();
      for (let i = 8; i >= 0; i--) days.add(addDays(today, -i));
      // 90-day reports stay in their inbox for about a year: every day one was finished on can still be filled in
      for (const d of await d90Days().catch(() => [])) if (d <= today) days.add(d);
      for (const d of [...days].sort()) { const n = await snapshotHistory(d); if (n) saved[d] = n; }
      return NextResponse.json({ ok: true, saved }, noStore);
    }
    if (body.action === "seen") {
      const before = /^\d{4}-\d{2}-\d{2}$/.test(body.before ?? "") ? body.before! : bkkToday();
      return NextResponse.json({ seen: await seenBefore((Array.isArray(body.pps) ? body.pps : []).slice(0, 300).map(String), before) }, noStore);
    }
    if (body.action === "repeat") return NextResponse.json(await repeatReport(), noStore);
    return NextResponse.json(await searchHistory(String(body.q ?? "").slice(0, 80)), noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
