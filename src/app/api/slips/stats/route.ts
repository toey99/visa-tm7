// GET /api/slips/stats?from=YYYY-MM-DD&to=YYYY-MM-DD → money received by bank transfer, per accounting day and agency.
// Counts the slips of every slip room (same rule as the room's own total: a real slip, not a repeat, not left out by hand)
// plus hand-entered ledger lines that carry a slip picture (books without a slip room, e.g. uu).
// Signed-in users only — the proxy gates this route.
import { NextRequest, NextResponse } from "next/server";
import { blobFetchUrl, blobList } from "@/lib/blob";
import { LEDGER_BOOKS, type Adjustment, type LedgerBook } from "@/lib/ledger/types";
import { SLIP_BOOKS, addDays, bkkDay, counted, type SlipBookId, type SlipItem } from "@/lib/slips/types";
import { safeDay } from "@/lib/slips/store";

export const runtime = "nodejs";
export const maxDuration = 60;

type Row = { day: string; who: string; inAmt: number; inN: number; outAmt: number; outN: number };

async function readAll<T>(prefix: string, keep: (pathname: string) => boolean): Promise<{ pathname: string; body: T }[]> {
  const blobs = (await blobList(prefix)).filter((b) => b.pathname.endsWith(".json") && keep(b.pathname));
  const out: { pathname: string; body: T }[] = [];
  for (let i = 0; i < blobs.length; i += 20) {
    const part = await Promise.all(blobs.slice(i, i + 20).map(async (b) => {
      try { const r = await blobFetchUrl(b.url, true); return r.ok ? { pathname: b.pathname, body: (await r.json()) as T } : null; } catch { return null; }
    }));
    for (const p of part) if (p) out.push(p);
  }
  return out;
}

export async function GET(req: NextRequest) {
  const today = bkkDay(Date.now());
  const to = safeDay(req.nextUrl.searchParams.get("to")) ?? today;
  let from = safeDay(req.nextUrl.searchParams.get("from")) ?? `${to.slice(0, 8)}01`;
  if (from > to) from = to;
  if (from < addDays(to, -200)) from = addDays(to, -200);
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); ) {
    months.push(m);
    const y = +m.slice(0, 4), mo = +m.slice(5, 7);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
  }
  const inRange = (d: string) => d >= from && d <= to;
  try {
    const rows = new Map<string, Row>();
    const row = (day: string, who: string) => {
      const k = `${day}|${who}`;
      let r = rows.get(k);
      if (!r) { r = { day, who, inAmt: 0, inN: 0, outAmt: 0, outN: 0 }; rows.set(k, r); }
      return r;
    };
    const jobs: Promise<void>[] = [];
    for (const book of Object.keys(SLIP_BOOKS) as SlipBookId[]) for (const m of months) jobs.push((async () => {
      const re = new RegExp(`^slips/${book}/(\\d{4}-\\d{2}-\\d{2})/[^/]+\\.json$`);
      const items = await readAll<SlipItem>(`slips/${book}/${m}`, (p) => { const x = p.match(re); return !!x && inRange(x[1]); });
      for (const { body: it } of items) {
        if (!it || !it.day || !inRange(it.day) || !counted(it)) continue;
        const r = row(it.day, SLIP_BOOKS[book].label);
        if (it.out) { r.outAmt += it.amount; r.outN++; } else { r.inAmt += it.amount; r.inN++; }
      }
    })());
    for (const book of Object.keys(LEDGER_BOOKS) as LedgerBook[]) for (const m of months) jobs.push((async () => {
      const re = new RegExp(`^ledger/${book}/days/(\\d{4}-\\d{2}-\\d{2})\\.json$`);
      const days = await readAll<{ adjustments?: Adjustment[] }>(`ledger/${book}/days/${m}`, (p) => { const x = p.match(re); return !!x && inRange(x[1]); });
      for (const { pathname, body } of days) {
        const day = pathname.match(re)![1];
        for (const a of body?.adjustments ?? []) {
          if (!a || !a.slip || !(a.amount > 0)) continue;
          const r = row(day, LEDGER_BOOKS[book].agent);
          r.inAmt += a.amount; r.inN++;
        }
      }
    })());
    await Promise.all(jobs);
    const list = [...rows.values()].map((r) => ({ ...r, inAmt: Math.round(r.inAmt * 100) / 100, outAmt: Math.round(r.outAmt * 100) / 100 })).sort((a, b) => a.day.localeCompare(b.day) || a.who.localeCompare(b.who));
    return NextResponse.json({ from, to, today, rows: list }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
