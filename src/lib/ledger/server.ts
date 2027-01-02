// =============================================================
// Agent ledger — server side: storage + the daily computation
// =============================================================
//   ledger/<BOOK>/config.json          prices, opening balance, LINE group
//   ledger/<BOOK>/days/<YYYY-MM-DD>.json  hand edits (adjustments, note) and, once
//                                          closed, a frozen snapshot of the day
// A day is computed live from the boards (days/ + run/ for every office), the
// transfer-slip room and the 90-day inbox. Boards are purged after a week, so
// days older than yesterday are frozen automatically the first time they are
// read — the running balance never depends on a board that has disappeared.
import { blobGetJson, blobGetJsonMany, blobPut, mapLimit } from "@/lib/blob";
import { boardFolder, loadManifest, readRecords, type PersonRec } from "@/lib/day-server";
import { peekItemsShared } from "@/lib/d90/store";
import { bkkDay, buildCases, finishedAt } from "@/lib/d90/types";
import { OFFICE_IDS, type OfficeId } from "@/lib/offices";
import { listSlips } from "@/lib/slips/store";
import { jobsInRange } from "@/lib/jobs/store";
import { SLIP_BOOKS, bkkTime, counted } from "@/lib/slips/types";
import { loadConfig as loadGroups } from "@/lib/d90/store";
import { overstayInfo } from "@/lib/today/types";
import { carKey } from "@/lib/visarun/cars";
import { applyOverrides, type ChargeOverride, type Corrections,
  addDays, bkkToday, defaultPrices, pricesOn, LEDGER_BOOKS, type Adjustment, type ChargeLine, type CreditLine, type DayComputed, type DayEdits,
  type DayLedger, type LedgerBook, type LedgerConfig, type Prices,
} from "./types";

// Where each book starts when nothing has been saved yet (the last hand-written closing)
const OPENING: Partial<Record<LedgerBook, { day: string; amount: number }>> = { ARTAO: { day: "2026-11-15", amount: 162607.8 }, UU: { day: "2026-11-25", amount: 0 }, NUNA: { day: "2026-11-25", amount: 0 } };
const root = (book: LedgerBook) => `ledger/${book}/`;
const cfgPath = (book: LedgerBook) => `${root(book)}config.json`;
const CORRECTIONS = "ledger/corrections.json";
export async function loadCorrections(): Promise<Corrections> { return (await blobGetJson<Corrections>(CORRECTIONS)) ?? {}; }
const dayPath = (book: LedgerBook, day: string) => `${root(book)}days/${day}.json`;
export const safeDay = (d: unknown) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
const toKey = (day: string) => `${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}`;   // YYYY-MM-DD → DDMMYYYY (board folder)
const toDdmmyyyy = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown) => (typeof v === "string" ? v : "");
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "");

export async function loadLedgerConfig(book: LedgerBook): Promise<LedgerConfig> {
  const c = await blobGetJson<LedgerConfig>(cfgPath(book));
  const prices: Prices = { ...defaultPrices(book), ...(c?.prices ?? {}) };
  const before = (c?.before ?? []).filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b?.until ?? "")).map((b) => ({ until: b.until, prices: { ...defaultPrices(book), ...(b.prices ?? {}) } }));
  return { prices, ...(before.length ? { before } : {}), opening: c?.opening ?? OPENING[book] ?? { day: bkkToday(), amount: 0 }, lineGroupId: c?.lineGroupId, updatedAt: c?.updatedAt };
}
export async function saveLedgerConfig(book: LedgerBook, c: LedgerConfig): Promise<void> {
  await blobPut(cfgPath(book), JSON.stringify({ ...c, updatedAt: new Date().toISOString() }), "application/json");
}
export async function loadDayEdits(book: LedgerBook, day: string): Promise<DayEdits> {
  return normEdits(await blobGetJson<DayEdits>(dayPath(book, day)));
}
function normEdits(e: DayEdits | null | undefined): DayEdits {
  return { adjustments: e?.adjustments ?? [], note: e?.note ?? "", closedAt: e?.closedAt, snapshot: e?.snapshot, backup: e?.backup, overrides: e?.overrides };
}
export async function saveDayEdits(book: LedgerBook, day: string, e: DayEdits): Promise<void> {
  await blobPut(dayPath(book, day), JSON.stringify(e), "application/json");
}

const isAgent = (fields: Record<string, unknown> | undefined, agent: string) => norm(str(fields?.agent)) === norm(agent);
const active = (p: PersonRec) => !p.cancelled && !p.movedTo;

function overstayItems(f: Record<string, unknown>, day: string, prices: Prices, grace: boolean): { label: string; amount: number }[] {
  if (!f.overstay) return [];
  let days = Math.max(0, Math.floor(num(f.overstayDays)));
  if (!days) {
    const info = overstayInfo(str(f.arrivalDate), str(f.admittedUntil), str(f.visaType), toDdmmyyyy(day), undefined, grace);
    days = info?.days ?? 0;
  }
  const items = [{ label: "overstay", amount: prices.overstayBase }];
  if (days) items.push({ label: `ค่าปรับ ${days} วัน`, amount: days * prices.overstayPerDay });
  return items;
}

// money the customer handed us at the counter — only while the card still says
// "เก็บ"; once it is switched to จ่ายแล้ว / ไม่เก็บ / hold the money came another
// way (the agent's transfer slip), even if an old paidHow is still on the card
function paidDirect(f: Record<string, unknown>): number {
  if (str(f.pay) !== "collect") return 0;
  const how = str(f.paidHow);
  if (how !== "cash" && how !== "transfer") return 0;
  return num(f.paidAmount) || num(f.amount);
}

// the agent's "collect this too" money inside what the customer paid us (only once it has really come in)
function extraPart(f: Record<string, unknown>): { extra?: number; extraNote?: string } {
  const got = paidDirect(f), extra = Math.min(num(f.extra), got);
  return extra > 0 ? { extra, extraNote: str(f.extraNote) || undefined } : {};
}

const nameLF = (f: Record<string, unknown>) => [str(f.lastName), str(f.firstName)].filter(Boolean).join(" ").trim();
function personName(f: Record<string, unknown>): string {
  const en = [str(f.firstName), str(f.lastName)].filter(Boolean).join(" ").trim();
  return en || str(f.chineseName) || str(f.passportNo);
}

async function readBoard(ns: "days" | "run", day: string, office: OfficeId): Promise<PersonRec[]> {
  const folder = boardFolder(ns, toKey(day), office);
  const m = await loadManifest(ns, toKey(day), office, folder);
  if (!m) return [];
  return readRecords(folder, Object.keys(m.entries));
}

/** Compute one day live from the boards, the slip room and the 90-day inbox. */
export async function computeDay(book: LedgerBook, day: string, prices: Prices): Promise<DayComputed> {
  const { agent, slipBook } = LEDGER_BOOKS[book];
  const charges: ChargeLine[] = [];
  const credits: CreditLine[] = [];
  // Two-way slip room linked to a LINE group → the ticket slips posted there are what the agent is
  // charged (on the day we paid); the ✈ amount typed on a visa-run card is then only a note, so
  // the same ticket is never charged twice.
  let ticketsFromSlips = false;
  if (slipBook && SLIP_BOOKS[slipBook].twoWay) {
    try { ticketsFromSlips = Object.values((await loadGroups()).groups).some((g) => g.status === "allowed" && g.target?.ns === "slips" && g.target.office === slipBook); } catch { /* treat as not linked */ }
  }

  // The 90-day inbox, the long-stay jobs and the slip room do not depend on the boards: start
  // them now so they load while the boards do (one after another a live day took ~3 s).
  const quiet = <T,>(p: Promise<T>) => { p.catch(() => {}); return p; };   // awaited further down; never an unhandled rejection
  const d90P = prices.chargeD90 ? quiet(peekItemsShared()) : null;
  const jobsP = quiet(jobsInRange(day, day));
  const slipsP = slipBook ? quiet(listSlips(slipBook, day)) : null;

  // extension boards
  await Promise.all(OFFICE_IDS.map(async (office) => {
    if (office === "CHIANG_SAEN") return;
    const people = await readBoard("days", day, office);
    for (const p of people.filter(active)) {
      const f = p.fields ?? {};
      if (!isAgent(f, agent)) continue;
      const base = office === "BANGKOK" ? prices.extBANGKOK : office === "TR_BANGKOK" ? prices.extTR : office === "NONTHABURI" ? prices.extNONTHABURI : office === "RAYONG" ? prices.extRAYONG : office === "VFS_PATTAYA" ? prices.vfsPattaya : prices.vfs;
      const items = [{ label: office === "VFS_PATTAYA" ? "VFS พัทยา" : office === "VFS_BANGKOK" ? "VFS" : `ต่อ 30 วัน ${office === "BANGKOK" ? "IT" : office === "TR_BANGKOK" ? "TR ตึก B" : office === "NONTHABURI" ? "นนท์" : "ระยอง"}`, amount: base }];
      // 📕 ย้ายเล่ม: on top of the extension — or on its own, when the person only moves the stamps
      if (f.transfer) { const tf = { label: "📕 ย้ายเล่ม", amount: prices.transfer }; if (f.transferOnly) items.splice(0, 1, tf); else items.push(tf); }
      // VIP paid by the customer straight to us: not on the agent's bill, and that 500 inside any
      // counter cash is ours, not a payment on the agent's account
      const vipSelf = !!f.vip && str(f.vipPay) === "customer";
      if (f.vip && prices.chargeVip && !vipSelf) items.push({ label: "VIP", amount: prices.vip });
      items.push(...overstayItems(f, day, prices, true));
      const flags = [f.transfer ? "📕" : "", f.vip ? "👑" : "", f.overstay ? "🐢" : ""].filter(Boolean).join("");
      charges.push({ id: p.id, src: "ext", office, name: personName(f), cn: str(f.chineseName) || undefined, lf: nameLF(f) || undefined, passport: str(f.passportNo), items, amount: items.reduce((s, i) => s + i.amount, 0), paidDirect: Math.max(0, paidDirect(f) - (vipSelf ? prices.vip : 0)), ...extraPart(f), flags: flags + (vipSelf ? " (VIP ลูกค้าจ่ายเอง)" : "") });
    }
  }));

  // visa-run boards — the car price depends on how many ride in the car (any agent)
  await Promise.all(OFFICE_IDS.map(async (office) => {
    const people = (await readBoard("run", day, office)).filter(active);
    if (!people.length) return;
    const perCar = new Map<string, number>();
    for (const p of people) { const car = carKey(p.fields); perCar.set(car, (perCar.get(car) ?? 0) + 1); }   // car + round = one ride
    for (const p of people) {
      const f = p.fields ?? {};
      if (!isAgent(f, agent)) continue;
      const car = carKey(f);
      const solo = !!car && perCar.get(car) === 1;
      const indian = /india/i.test(str(f.nationality)) && prices.runIndian > 0;   // Indian passport: its own per-head price where the book sets one
      const items = [indian ? { label: "วีซ่ารัน (🇮🇳 อินเดีย)", amount: prices.runIndian } : { label: solo ? "วีซ่ารัน (รถ 1 คน)" : "วีซ่ารัน", amount: solo ? prices.runSolo : prices.runShared }];
      if (f.run === "RUN30") items.push({ label: "🐰 +30 วัน", amount: prices.run30 });
      if (f.cambodia) items.push({ label: "🐻 กัมพูชา", amount: prices.cambodia });
      if (f.dtv && prices.runDtv) items.push({ label: "DTV", amount: prices.runDtv });
      if (f.wetPassport && prices.runWet) items.push({ label: "💧 พาสปอร์ตเปียกน้ำ", amount: prices.runWet });
      if (f.runVip && solo && prices.runVip) items.push({ label: "⏰ VIP นอกช่วงเวลา", amount: prices.runVip });   // off-hours: only a car with one passenger
      items.push(...overstayItems(f, day, prices, false));
      if (num(f.ticket) > 0 && !ticketsFromSlips) items.push({ label: "✈ ค่าตั๋ว (สำรองจ่าย)", amount: num(f.ticket) });   // flight ticket we paid up front — passed on at cost
      const flags = [f.run === "RUN30" ? "🐰" : "", f.cambodia ? "🐻" : "", f.overstay ? "🐢" : "", f.vip ? "👑" : ""].filter(Boolean).join("");
      charges.push({ id: p.id, src: "run", office, name: personName(f), cn: str(f.chineseName) || undefined, lf: nameLF(f) || undefined, passport: str(f.passportNo), items, amount: items.reduce((s, i) => s + i.amount, 0), paidDirect: paidDirect(f), ...extraPart(f), flags });
    }
  }));

  // 90-day reports FINISHED that day — a case counts on the day its result slip
  // came back and was matched to the passport (not the day the passport arrived)
  if (d90P) {
    try {
      const board = buildCases(await d90P);
      // A result that comes back AFTER its day was closed by hand (say 20:00, the book locked at 18:00)
      // is not in that day's frozen figures — so it is charged on the next day that was still open
      // when it arrived. Without this it would fall between the two days and never be billed.
      const closedCache = new Map<string, number>();
      const closedMs = async (d: string) => {
        if (!closedCache.has(d)) { const e = await loadDayEdits(book, d); closedCache.set(d, e.closedAt && e.snapshot ? Date.parse(e.closedAt) : 0); }
        return closedCache.get(d)!;
      };
      for (const c of board.cases) {
        const fin = finishedAt(c);   // slip arrival, or the moment it was closed by hand
        if (!fin) continue;
        const slipDay = bkkDay(fin);
        if (slipDay > day || slipDay < addDays(day, -7)) continue;
        let bill = slipDay;
        for (let i = 0; i < 7 && bill < day; i++) {            // roll past every day that was already locked when the slip arrived
          const at = await closedMs(bill);
          if (at && at < fin) bill = addDays(bill, 1); else break;
        }
        if (bill !== day) continue;
        const late = slipDay !== day;
        charges.push({ id: c.passport.id, src: "d90", office: "", name: c.passport.name, passport: c.passport.passportNo, items: [{ label: late ? `90 วัน (สำเร็จ ${slipDay.slice(8, 10)}/${slipDay.slice(5, 7)} หลังตัดยอด)` : "90 วัน (สำเร็จ)", amount: prices.d90 }], amount: prices.d90, paidDirect: 0, flags: "" });
      }
    } catch { /* inbox unavailable → no 90-day lines; the day can be closed by hand */ }
  }

  // long-stay visa jobs filed that day for this agent (priced per case on /jobs)
  try {
    for (const j of (await jobsP).filter((j) => j.status !== "ยกเลิก" && isAgent({ agent: j.agent }, agent))) {
      charges.push({ id: `job-${j.id}`, src: "ext", office: "", name: j.customer, cn: j.cn || undefined, lf: j.customer || undefined, passport: j.passportNo ?? "", items: [{ label: [j.type !== "อื่น ๆ" ? j.type : "", j.note ?? ""].filter(Boolean).join(" · ") || j.type, amount: j.sale }], amount: j.sale, paidDirect: j.collected ? (j.collect ?? 0) : 0, flags: "🗂" });   // cash taken from the customer on site → credited to the agent
    }
  } catch { /* no jobs file yet */ }

  // transfers in (slip room, that round)
  const slips = slipsP ? (await slipsP).filter(counted).sort((a, b) => a.ts - b.ts) : [];
  for (const s of slips) {
    if (s.out) charges.push({ id: `slip-${s.id}`, src: "adv", office: "", name: `สลิปจ่ายค่าตั๋ว ${bkkTime(s.ts)}${s.note ? ` · ${s.note}` : ""}`, passport: "", items: [{ label: "✈ ค่าตั๋ว (สำรองจ่าย)", amount: s.amount }], amount: s.amount, paidDirect: 0, flags: "✈" });
    else credits.push({ id: s.id, kind: "slip", label: [s.sender, s.ref].filter(Boolean).join(" · ") || "สลิปโอน", amount: s.amount, time: bkkTime(s.ts) });
  }
  for (const c of charges) if (c.paidDirect) credits.push({ id: `direct-${c.id}`, kind: "direct", label: `${c.name} จ่ายหน้างาน`, amount: c.paidDirect });

  charges.sort((a, b) => a.src.localeCompare(b.src) || a.office.localeCompare(b.office) || a.name.localeCompare(b.name));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    day, charges, credits,
    chargeTotal: r2(charges.reduce((s, c) => s + c.amount, 0)),
    creditTotal: r2(credits.reduce((s, c) => s + c.amount, 0)),
    computedAt: new Date().toISOString(),
  };
}

const withEdits = (raw: DayComputed, e: DayEdits, carryIn: number): DayLedger => {
  const c = applyOverrides(raw, e.overrides);
  const adjustTotal = e.adjustments.reduce((s, a) => s + (Number.isFinite(a.amount) ? a.amount : 0), 0);
  return { ...c, carryIn, adjustments: e.adjustments, adjustTotal, carryOut: Math.round((carryIn + c.creditTotal + adjustTotal - c.chargeTotal) * 100) / 100, note: e.note, closedAt: e.closedAt, backupAt: e.backup ? (e.backup.closedAt ?? "?") : undefined };
};

/**
 * The ledger from the opening day up to `to` (inclusive). Days up to the day
 * before yesterday are frozen on first read; today and yesterday are live.
 */
export async function ledgerRange(book: LedgerBook, to: string, cfg?: LedgerConfig): Promise<{ config: LedgerConfig; days: DayLedger[] }> {
  const config = cfg ?? (await loadLedgerConfig(book));
  const start = config.opening.day;
  if (to < start) return { config, days: [] };   // before the book opens: nothing to show, nothing to freeze
  const freezeBefore = addDays(bkkToday(), -1);   // < yesterday → freeze
  const out: DayLedger[] = [];
  let carry = config.opening.amount;
  const dayList: string[] = [];
  for (let day = start; day <= to && dayList.length <= 400; day = addDays(day, 1)) dayList.push(day);   // safety — a year of days at most
  // Each day is its own file and one read takes ~0.4 s, so read them side by side (a month one by
  // one was 8–10 s). Snapshots make old days free; live days hit the boards. Only the running
  // balance needs the days in order, and that is plain arithmetic afterwards.
  const many = await blobGetJsonMany<DayEdits>(`${root(book)}days/`);   // database: the whole book in one query
  const loaded = await mapLimit(dayList, 8, async (day) => {
    const edits = many ? normEdits(many.get(dayPath(book, day))) : await loadDayEdits(book, day);
    let comp = edits.closedAt && edits.snapshot ? edits.snapshot : null;
    if (!comp) {
      comp = await computeDay(book, day, pricesOn(config, day));
      if (day < freezeBefore) {
        edits.closedAt = new Date().toISOString();
        edits.snapshot = comp;
        await saveDayEdits(book, day, edits);
      }
    }
    return { comp, edits };
  });
  for (const { comp, edits } of loaded) {
    const d = withEdits(comp, edits, carry);
    out.push(d);
    carry = d.carryOut;
  }
  return { config, days: out };
}

/** Thrown when reopening a locked day would change its figures and the caller has not confirmed it. */
export class ReopenNeedsConfirm extends Error {
  constructor(public was: { charge: number; credit: number }, public now: { charge: number; credit: number }) { super("reopen needs confirm"); }
}

export async function updateDay(book: LedgerBook, day: string, patch: { adjustments?: Adjustment[]; note?: string; close?: boolean; reopen?: boolean; force?: boolean; restore?: boolean; overrides?: Record<string, ChargeOverride> }, prices: Prices): Promise<DayEdits> {
  const e = await loadDayEdits(book, day);
  if (patch.adjustments) e.adjustments = patch.adjustments.filter((a) => a && typeof a.id === "string").map((a) => ({ id: a.id.slice(0, 40), label: String(a.label ?? "").slice(0, 120), amount: Number.isFinite(Number(a.amount)) ? Number(a.amount) : 0, ...(typeof a.slip === "string" && /^slips\/[A-Z][A-Z0-9_]*\/img\/\d{6}\/[A-Za-z0-9_-]+\.(?:jpg|png|webp)$/.test(a.slip) ? { slip: a.slip, ...(typeof a.bank === "string" && /^[A-Z]{2,10}$/.test(a.bank) ? { bank: a.bank } : {}) } : {}) }));
  if (typeof patch.note === "string") e.note = patch.note.slice(0, 2000);
  if (patch.overrides && typeof patch.overrides === "object") {
    const ov: Record<string, ChargeOverride> = {};
    for (const [k, v] of Object.entries(patch.overrides).slice(0, 300)) {
      const amount = Number(v?.amount);
      const was = Number(v?.was);
      if (Number.isFinite(amount) && amount >= 0) ov[k.slice(0, 80)] = { amount, note: String(v?.note ?? "").slice(0, 80), ...(Number.isFinite(was) ? { was } : {}) };
    }
    e.overrides = ov;
    // one small file for the dashboard: it would otherwise have to open every day of every book
    try {
      const all = await loadCorrections();
      const lines = Object.values(ov).filter((o) => o.was !== undefined && o.amount !== o.was);
      const days = { ...(all[book] ?? {}) };
      if (lines.length) days[day] = { diff: lines.reduce((s, o) => s + o.amount - (o.was ?? o.amount), 0), n: lines.length }; else delete days[day];
      await blobPut(CORRECTIONS, JSON.stringify({ ...all, [book]: days }), "application/json");
    } catch (err) { console.warn("[ledger] corrections index not updated", err); }
  }
  if (patch.reopen && e.snapshot) {
    // A locked day keeps its own figures; reopening re-reads the boards, and for an old day those
    // may be gone (weekly clean-up) — its work and counter cash would silently drop out. So look
    // first: if the fresh figures differ, the caller must confirm, and the locked ones are kept as a backup.
    const fresh = await computeDay(book, day, prices);
    const was = { charge: e.snapshot.chargeTotal, credit: e.snapshot.creditTotal }, now = { charge: fresh.chargeTotal, credit: fresh.creditTotal };
    if (!patch.force && (Math.abs(was.charge - now.charge) > 0.005 || Math.abs(was.credit - now.credit) > 0.005)) throw new ReopenNeedsConfirm(was, now);
    e.backup = { snapshot: e.snapshot, closedAt: e.closedAt };
    delete e.closedAt; delete e.snapshot;
  }
  if (patch.restore && e.backup) { e.snapshot = e.backup.snapshot; e.closedAt = e.backup.closedAt ?? new Date().toISOString(); delete e.backup; }
  if (patch.close) { e.snapshot = await computeDay(book, day, prices); e.closedAt = new Date().toISOString(); }
  await saveDayEdits(book, day, e);
  return e;
}
