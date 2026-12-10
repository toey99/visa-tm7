// GET  /api/slips/stats?from=YYYY-MM-DD&to=YYYY-MM-DD → money received by bank transfer, per accounting day, agency and receiving bank.
// POST /api/slips/stats { from, to } → read the receiving bank of a few older slips that were filed before it was recorded → { done, left }
// Counts the slips of every slip room (same rule as the room's own total: a real slip, not a repeat, not left out by hand)
// plus hand-entered ledger lines that carry a slip picture (books without a slip room, e.g. uu).
// Signed-in users only — the proxy gates this route.
import { NextRequest, NextResponse } from "next/server";
import { blobFetchUrl, blobGetByPath, blobGetJson, blobList } from "@/lib/blob";
import { LEDGER_BOOKS, type Adjustment, type LedgerBook } from "@/lib/ledger/types";
import { readSlipImage } from "@/lib/slips/ocr";
import { SLIP_BOOKS, addDays, bkkDay, counted, matchAccount, type ReceiveAccount, type SlipBookId, type SlipItem } from "@/lib/slips/types";
import { getSlip, safeDay, saveSlip } from "@/lib/slips/store";

export const runtime = "nodejs";
export const maxDuration = 60;

type Row = { day: string; who: string; bank: string; inAmt: number; inN: number; outAmt: number; outN: number };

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

function range(fromRaw: unknown, toRaw: unknown) {
  const today = bkkDay(Date.now());
  const to = safeDay(toRaw) ?? today;
  let from = safeDay(fromRaw) ?? `${to.slice(0, 8)}01`;
  if (from > to) from = to;
  if (from < addDays(to, -200)) from = addDays(to, -200);
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); ) {
    months.push(m);
    const y = +m.slice(0, 4), mo = +m.slice(5, 7);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
  }
  return { today, from, to, months, inRange: (d: string) => d >= from && d <= to };
}

/** Every counted slip of every slip room in the range. */
async function slipsIn(months: string[], inRange: (d: string) => boolean): Promise<{ book: SlipBookId; it: SlipItem }[]> {
  const out: { book: SlipBookId; it: SlipItem }[] = [];
  await Promise.all((Object.keys(SLIP_BOOKS) as SlipBookId[]).flatMap((book) => months.map(async (m) => {
    const re = new RegExp(`^slips/${book}/(\\d{4}-\\d{2}-\\d{2})/[^/]+\\.json$`);
    const items = await readAll<SlipItem>(`slips/${book}/${m}`, (p) => { const x = p.match(re); return !!x && inRange(x[1]); });
    for (const { body: it } of items) if (it && it.day && inRange(it.day) && counted(it)) out.push({ book, it });
  })));
  return out;
}
const needsBank = (it: SlipItem) => !it.out && !it.toBank && !it.bankRead && !!it.img;

export async function GET(req: NextRequest) {
  const { today, from, to, months, inRange } = range(req.nextUrl.searchParams.get("from"), req.nextUrl.searchParams.get("to"));
  try {
    const rows = new Map<string, Row>();
    const row = (day: string, who: string, bank: string) => {
      const k = `${day}|${who}|${bank}`;
      let r = rows.get(k);
      if (!r) { r = { day, who, bank, inAmt: 0, inN: 0, outAmt: 0, outN: 0 }; rows.set(k, r); }
      return r;
    };
    let unread = 0;
    const accounts = (await blobGetJson<{ accounts?: ReceiveAccount[] }>("slips/accounts.json"))?.accounts ?? [];
    // "@label" = one of the owner's accounts; otherwise the bank code read from the slip
    const keyFor = (bank: string | undefined, printed: string | undefined) => {
      const a = matchAccount(printed, accounts) ?? (!printed && bank ? (accounts.filter((x) => x.bank === bank).length === 1 ? accounts.find((x) => x.bank === bank)! : null) : null);
      return a ? `@${a.label}` : bank ?? "";
    };
    const loose = new Map<string, { printed: string; bank: string; n: number; amt: number }>();
    const ledgerJob = Promise.all((Object.keys(LEDGER_BOOKS) as LedgerBook[]).flatMap((book) => months.map(async (m) => {
      const re = new RegExp(`^ledger/${book}/days/(\\d{4}-\\d{2}-\\d{2})\\.json$`);
      const days = await readAll<{ adjustments?: Adjustment[] }>(`ledger/${book}/days/${m}`, (p) => { const x = p.match(re); return !!x && inRange(x[1]); });
      for (const { pathname, body } of days) {
        const day = pathname.match(re)![1];
        for (const a of body?.adjustments ?? []) {
          if (!a || !a.slip || !(a.amount > 0)) continue;
          const r = row(day, LEDGER_BOOKS[book].agent, keyFor(a.bank, undefined));
          r.inAmt += a.amount; r.inN++;
        }
      }
    })));
    for (const { book, it } of await slipsIn(months, inRange)) {
      if (it.out) { const r = row(it.day, SLIP_BOOKS[book].label, ""); r.outAmt += it.amount; r.outN++; continue; }
      if (needsBank(it)) unread++;
      const key = keyFor(it.toBank, it.toAcct);
      if (!key.startsWith("@") && it.toAcct) {   // numbers that belong to no account yet → offered on the page
        const k = `${it.toBank ?? ""}|${it.toAcct.toLowerCase()}`;
        const l = loose.get(k) ?? { printed: it.toAcct, bank: it.toBank ?? "", n: 0, amt: 0 };
        l.n++; l.amt += it.amount; loose.set(k, l);
      }
      const r = row(it.day, SLIP_BOOKS[book].label, key);
      r.inAmt += it.amount; r.inN++;
    }
    await ledgerJob;
    const list = [...rows.values()].map((r) => ({ ...r, inAmt: Math.round(r.inAmt * 100) / 100, outAmt: Math.round(r.outAmt * 100) / 100 })).sort((a, b) => a.day.localeCompare(b.day) || a.who.localeCompare(b.who) || a.bank.localeCompare(b.bank));
    return NextResponse.json({ from, to, today, rows: list, unread, accounts, loose: [...loose.values()].sort((a, b) => b.amt - a.amt).slice(0, 30) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  let body: { from?: string; to?: string } = {};
  try { body = (await req.json()) as typeof body; } catch { /* defaults */ }
  const { months, inRange } = range(body.from, body.to);
  try {
    const todo = (await slipsIn(months, inRange)).filter(({ it }) => needsBank(it));
    const batch = todo.slice(0, 6);
    let done = 0;
    await Promise.all(batch.map(async ({ book, it }) => {
      try {
        const r = await blobGetByPath(it.img);
        if (!r || !r.ok) throw new Error("no picture");
        const mime = it.img.endsWith(".png") ? "image/png" : it.img.endsWith(".webp") ? "image/webp" : "image/jpeg";
        const read = await readSlipImage(await r.arrayBuffer(), mime);
        // only the receiving bank is added — amount, round and everything set by hand stay as they are
        const cur = await getSlip(book, it.day, it.id);
        if (!cur) return;
        await saveSlip(book, { ...cur, toBank: read.toBank, toAcct: read.toAcct, bankRead: true });
        done++;
      } catch (e) {
        console.error("[slips/stats] bank read failed", it.id, e);
      }
    }));
    return NextResponse.json({ done, left: todo.length - done, failed: batch.length - done }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
