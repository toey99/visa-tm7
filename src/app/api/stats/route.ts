// GET  /api/stats?from=YYYY-MM-DD&to=YYYY-MM-DD  → { pricing, days: DaySummary[], rows?: … }
// GET  /api/stats?ahead=30                       → { ahead: DaySummary[] }  boards prepared for the coming days
// POST /api/stats { pricing }                      → saves pricing/config.json
// POST /api/stats { rebuild: "YYYY-MM-DD" }        → re-snapshots one day from the boards
// Signed-in users only (proxy).
import { NextRequest, NextResponse } from "next/server";
import { addDays, bkkToday, loadPricing, savePricing, snapshotDay, statsAhead, statsRange, summarize, JOB_EXTRA, JOB_FIX, JOB_LONG } from "@/lib/stats/daily";
import { withDefaults, type Pricing } from "@/lib/stats/pricing";
import { jobsInRange } from "@/lib/jobs/store";
import { extrasInRange } from "@/lib/extras/store";
import { loadCorrections } from "@/lib/ledger/server";
import { LEDGER_BOOKS, type LedgerBook } from "@/lib/ledger/types";

export const runtime = "nodejs";
export const maxDuration = 60;
const safeDay = (d: unknown) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    // ?ahead=30 → what is already booked on the boards of the coming days, priced like any other day
    if (q.get("ahead")) {
      const pricing = await loadPricing();
      const n = Number(q.get("ahead")) || 30;
      // long-stay jobs already dated ahead count on their filing day here too
      const jobs = (await jobsInRange(addDays(bkkToday(), 1), addDays(bkkToday(), Math.min(60, Math.max(1, n)))).catch(() => [])).filter((j) => j.status !== "ยกเลิก");
      const ahead = (await statsAhead(n, jobs.map((j) => j.day))).map((x) => summarize(x, pricing));
      for (const j of jobs) {
        const d = ahead.find((x) => x.day === j.day);
        if (!d) continue;
        d.people += 1; d.jobs = (d.jobs ?? 0) + 1;
        d.sale += j.sale; d.cost += j.cost; d.profit = d.sale - d.cost;
        if (j.collected) d.collected += j.collect ?? 0; else d.toCollect += j.collect ?? 0;   // cash to take from the customer on site
      }
      const booked = ahead.filter((d) => d.people > 0);
      return NextResponse.json({ ahead: booked, today: bkkToday() }, { headers: { "Cache-Control": "no-store" } });
    }
    const to = safeDay(q.get("to")) ?? bkkToday();
    const from = safeDay(q.get("from")) ?? addDays(to, -29);
    const pricing = await loadPricing();
    const days = (await statsRange(from, to)).map((s) => summarize(s, pricing));
    // long-stay visa jobs (Non-O, Non-B …) count on the day they were filed
    const jobs = (await jobsInRange(from, to).catch(() => [])).filter((j) => j.status !== "ยกเลิก");
    for (const j of jobs) {
      const d = days.find((x) => x.day === j.day);
      if (!d) continue;
      d.people += 1; d.jobs = (d.jobs ?? 0) + 1;
      d.sale += j.sale; d.cost += j.cost; d.profit = d.sale - d.cost;
      if (j.collected) d.collected += j.collect ?? 0; else d.toCollect += j.collect ?? 0;   // cash on site for this job
      const a = j.agent || "ลูกค้าตรง";
      const ag = (d.byAgent[a] ??= { people: 0, sale: 0, cost: 0 });
      ag.people += 1; ag.sale += j.sale; ag.cost += j.cost;
      const jb = (d.byJob[`${JOB_LONG}|${j.type || "อื่น ๆ"}`] ??= { people: 0, sale: 0, cost: 0 });
      jb.people += 1; jb.sale += j.sale; jb.cost += j.cost;
    }
    // off-board work entered by hand on the dashboard (lump lines: people, sale, cost, counter money)
    const extras = await extrasInRange(from, to).catch(() => []);
    for (const x of extras) {
      const d = days.find((y) => y.day === x.day);
      if (!d) continue;
      d.people += x.people; d.arrived += x.people; d.extras = (d.extras ?? 0) + x.people;
      d.sale += x.sale; d.cost += x.cost; d.profit = d.sale - d.cost;
      if (x.how !== "none") d.collected += x.sale;
      const ag = (d.byAgent[x.agent || "ลูกค้าตรง"] ??= { people: 0, sale: 0, cost: 0 });
      ag.people += x.people; ag.sale += x.sale; ag.cost += x.cost;
      const jb = (d.byJob[`${JOB_EXTRA}|${(x.label || "").trim().slice(0, 40)}`] ??= { people: 0, sale: 0, cost: 0 });
      jb.people += x.people; jb.sale += x.sale; jb.cost += x.cost;
    }
    // charge lines corrected by hand in an agent's ledger (a discount, a special price): the sale to that agent moves with them
    const corrections: { day: string; agent: string; diff: number; n: number }[] = [];
    const corr = await loadCorrections().catch(() => ({}) as Awaited<ReturnType<typeof loadCorrections>>);
    for (const book of Object.keys(corr) as LedgerBook[]) {
      const agent = LEDGER_BOOKS[book]?.agent;
      if (!agent) continue;
      for (const [day, c] of Object.entries(corr[book] ?? {})) {
        const d = days.find((y) => y.day === day);
        if (!d || !c.diff) continue;
        d.sale += c.diff; d.profit = d.sale - d.cost;
        const ag = (d.byAgent[agent] ??= { people: 0, sale: 0, cost: 0 });
        ag.sale += c.diff;
        (d.byJob[`${JOB_FIX}|`] ??= { people: 0, sale: 0, cost: 0 }).sale += c.diff;
        corrections.push({ day, agent, diff: c.diff, n: c.n });
      }
    }
    return NextResponse.json({ pricing, days, extras, corrections, from, to }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "stats failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { pricing?: Partial<Pricing>; rebuild?: string; effectiveFrom?: string };
    if (body.pricing) {
      // Earlier tables are kept by the server, never taken from the browser. With a start date the table
      // being replaced is filed for every day before it (an entry already filed for that date stays).
      const stored = await loadPricing();
      const next = withDefaults({ ...body.pricing, before: undefined });
      let before = stored.before ?? [];
      const from = safeDay(body.effectiveFrom);
      if (from) {
        const until = addDays(from, -1);
        if (!before.some((b) => b.until === until)) before = [...before, { until, pricing: { sale: stored.sale, cost: stored.cost } }];
      }
      await savePricing({ ...next, ...(before.length ? { before } : {}) });
    }
    const day = safeDay(body.rebuild);
    if (day) await snapshotDay(day, true);
    return NextResponse.json({ ok: true, pricing: await loadPricing() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "stats failed" }, { status: 500 });
  }
}
