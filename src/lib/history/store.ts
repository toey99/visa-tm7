// =============================================================
// Customer history — a small, permanent, text-only record of who was served
// =============================================================
// Boards (days/ and run/) are purged every week together with their pictures
// and PDFs. This keeps one short line per person per working day, so a
// returning customer can be looked up by passport number years later:
//   history/YYYY-MM-DD.json   { day, rows, builtAt }
// Text only (about 0.2 KB a person): no pictures, no forms, no address.
// Long-stay jobs are not copied here — they are kept for good under jobs/
// and are searched alongside.
import * as blob from "@/lib/blob";
import { blobFetchUrl, blobGetJson, blobList, blobPut, mapLimit } from "@/lib/blob";
import { boardFolder, loadManifest, readRecords } from "@/lib/day-server";
import { peekItemsShared } from "@/lib/d90/store";
import { bkkDay, buildCases, finishedAt, type D90Item } from "@/lib/d90/types";
import { jobsInRange } from "@/lib/jobs/store";
import { LEDGER_BOOKS, defaultPrices, type LedgerBook } from "@/lib/ledger/types";
import { OFFICES, OFFICE_IDS, type OfficeId } from "@/lib/offices";
import { loadPricing, priceRow, statRowsOf } from "@/lib/stats/daily";
import { pricingOn } from "@/lib/stats/pricing";
import type { Pricing } from "@/lib/stats/pricing";
import { extensionExpiry, runExpiry } from "@/lib/today/types";

export type HistRow = {
  day: string;              // YYYY-MM-DD the work was done
  src: "days" | "run" | "job" | "d90";
  office: string;           // office label ("" when a job has none)
  job: string;              // ต่อ 30 วัน / Visa run / long-stay job type …
  pp: string;               // passport number, upper case, no spaces
  oldPp?: string;           // previous passport (ย้ายเล่ม)
  name: string;             // SURNAME GIVEN
  cn: string;
  nat: string;
  agent: string;            // main agent ("ลูกค้าตรง" when none)
  sub: string;
  collect: number;          // THB to collect from the customer on site (0 = nothing)
  paid: number;             // THB actually received on site
  how: string;              // cash | transfer | waiting | agent | …
  vip?: boolean;
  sale?: number;            // what the job sold for, priced with the price table of the day it was kept
  cost?: number;
  until?: string;           // YYYY-MM-DD the customer may stay until after this job (when it can be worked out)
  status?: "cancelled" | "moved" | "noshow";
};
export type DayHistory = { day: string; rows: HistRow[]; builtAt: string; noD90?: boolean };

const path = (day: string) => `history/${day}.json`;
const toKey = (day: string) => `${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}`;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : 0; };
export const normPp = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const bkkToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

const isoOf = (d: Date | null) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "");
const ddmm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

async function boardRows(ns: "days" | "run", day: string, office: OfficeId, pricing: Pricing): Promise<HistRow[]> {
  const folder = boardFolder(ns, toKey(day), office);
  const m = await loadManifest(ns, toKey(day), office, folder);
  if (!m) return [];
  const recs = await readRecords(folder, Object.keys(m.entries));
  const past = day < bkkToday();
  const out: HistRow[] = [];
  const stat = statRowsOf(ns, day, office, recs);
  const extDays = str((m.meta ?? {}).extensionDays) || "30";
  for (const [i, p] of recs.entries()) {
    const f = (p.fields ?? {}) as Record<string, unknown>;
    const pp = normPp(str(f.passportNo));
    const name = [str(f.lastName), str(f.firstName)].filter(Boolean).join(" ").toUpperCase();
    if (!pp && !name) continue;                     // an empty card
    const job = ns === "run" ? (f.run === "RUN30" ? "Visa run + ต่อ 30 วัน" : "Visa run")
      : f.transfer && f.transferOnly ? "ย้ายเล่ม"
      : `${office.startsWith("VFS") ? "VFS" : office === "TR_BANGKOK" ? "ต่อ 30 วัน (TR)" : "ต่อ 30 วัน"}${f.transfer ? " + ย้ายเล่ม" : ""}`;
    const oldPp = normPp(str(f.oldPassportNo));
    const pr = priceRow(stat[i], pricing);
    let until = "";
    try {
      until = ns === "run" ? isoOf(runExpiry(ddmm(day), str(f.visaType), f.run === "RUN30" ? "RUN30" : "RUN", str(f.newUntil)))
        : f.transfer && f.transferOnly ? "" : isoOf(extensionExpiry(str(f.arrivalDate), str(f.admittedUntil), str(f.visaType), extDays, str(f.newUntil)));
    } catch { /* dates that cannot be read → no expiry */ }
    out.push({
      day, src: ns, office: OFFICES[office].label, job, pp, ...(oldPp ? { oldPp } : {}), name, cn: str(f.chineseName), nat: str(f.nationality).toUpperCase(),
      agent: str(f.agent) || "ลูกค้าตรง", sub: str(f.subAgent),
      collect: f.pay === "collect" ? num(f.amount) : 0, paid: num(f.paidAmount), how: str(f.paidHow),
      ...(f.vip ? { vip: true } : {}),
      ...(pr.sale ? { sale: pr.sale, cost: pr.cost } : {}),
      ...(until ? { until } : {}),
      ...(p.cancelled ? { status: "cancelled" as const } : p.movedTo ? { status: "moved" as const } : past && !p.arrived && ns === "days" ? { status: "noshow" as const } : {}),
    });
  }
  return out;
}

// 90-day reports count on the day the result came back (or the case was closed by hand) — the day they are billed.
// `until` holds the NEXT report date printed on the new slip.
const D90_AGENT = (() => { const b = (Object.keys(LEDGER_BOOKS) as LedgerBook[]).find((k) => defaultPrices(k).chargeD90); return b ? LEDGER_BOOKS[b].agent : "อาเต่า"; })();
const isoDdmm = (s: string) => { const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };
function d90Rows(items: D90Item[], pricing: Pricing, only?: string): HistRow[] {
  const out: HistRow[] = [];
  for (const c of buildCases(items).cases) {
    const fin = finishedAt(c);
    if (!fin) continue;
    const day = bkkDay(fin);
    if (only && day !== only) continue;
    const pp = normPp(c.passport.passportNo ?? ""), name = (c.passport.name ?? "").toUpperCase();
    if (!pp && !name) continue;
    const until = isoDdmm(c.slip?.nextDue ?? "");
    out.push({ day, src: "d90", office: "", job: "รายงานตัว 90 วัน", pp, name, cn: c.passport.cn ?? "", nat: (c.passport.nationality ?? "").toUpperCase(), agent: D90_AGENT, sub: "", collect: 0, paid: 0, how: "",
      ...(pricing.sale.d90 ? { sale: pricing.sale.d90, cost: pricing.cost.d90 } : {}), ...(until ? { until } : {}) });
  }
  return out;
}

export async function buildDayHistory(day: string): Promise<DayHistory> {
  const pricing = pricingOn(await loadPricing(), day);
  const d90 = await peekItemsShared().then((items) => d90Rows(items, pricing, day)).catch(() => null);   // null = inbox unavailable
  const parts = await Promise.all([
    ...OFFICE_IDS.filter((o) => o !== "CHIANG_SAEN").map((o) => boardRows("days", day, o, pricing)),
    ...OFFICE_IDS.map((o) => boardRows("run", day, o, pricing)),
  ]);
  return { day, rows: [...parts.flat(), ...(d90 ?? [])], builtAt: new Date().toISOString(), ...(d90 ? {} : { noD90: true }) };
}

/** Every day on which a 90-day report was finished (the inbox keeps about 400 days). */
export async function d90Days(): Promise<string[]> {
  const pricing = await loadPricing();
  return [...new Set(d90Rows(await peekItemsShared(), pricing).map((r) => r.day))].sort();
}

/** Store the day's lines. What a source can no longer give never erases what is already kept:
 *  purged boards keep their stored board lines, an unreachable 90-day inbox keeps the stored 90-day lines. */
export async function snapshotHistory(day: string): Promise<number> {
  const h = await buildDayHistory(day);
  const board = h.rows.filter((r) => r.src !== "d90"), d90 = h.rows.filter((r) => r.src === "d90");
  let rows = h.rows;
  if (!board.length || h.noD90) {
    const old = (await blobGetJson<DayHistory>(path(day)))?.rows ?? [];
    rows = [...(board.length ? board : old.filter((r) => r.src !== "d90")), ...(h.noD90 ? old.filter((r) => r.src === "d90") : d90)];
  }
  if (!rows.length) return 0;
  await blobPut(path(day), JSON.stringify({ day, rows, builtAt: h.builtAt }), "application/json");
  return rows.length;
}
export const hasHistory = async (day: string) => !!(await blobGetJson<DayHistory>(path(day)));

async function allDays(): Promise<DayHistory[]> {
  // Supabase store: every day in one query. Blob store: file by file.
  const many = (blob as unknown as { blobGetJsonMany?: <T>(prefix: string) => Promise<Map<string, T> | null> }).blobGetJsonMany;
  const got = many ? await many<DayHistory>("history/") : null;
  if (got) return [...got.values()].filter((d) => d && Array.isArray(d.rows));
  const files = (await blobList("history/")).filter((b) => /^history\/\d{4}-\d{2}-\d{2}\.json$/.test(b.pathname));
  const days = await mapLimit(files, 12, async (b) => { try { const r = await blobFetchUrl(b.url, true); return r.ok ? ((await r.json()) as DayHistory) : null; } catch { return null; } });
  return days.filter((d): d is DayHistory => !!d && Array.isArray(d.rows));
}

async function jobRows(): Promise<HistRow[]> {
  const today = bkkToday();
  const from = `${+today.slice(0, 4) - 3}${today.slice(4)}`, to = `${+today.slice(0, 4) + 1}${today.slice(4)}`;
  const jobs = await jobsInRange(from, to).catch(() => []);
  return jobs.map((j) => ({
    day: j.day, src: "job" as const, office: j.office ?? "", job: j.type, pp: normPp(j.passportNo ?? ""), name: (j.customer ?? "").toUpperCase(), cn: j.cn ?? "", nat: (j.nationality ?? "").toUpperCase(),
    agent: j.agent || "ลูกค้าตรง", sub: "", sale: j.sale || 0, cost: j.cost || 0, collect: j.collect ?? 0, paid: j.collected ? j.collect ?? 0 : 0, how: j.collected ? "cash" : "",
    ...(j.status === "ยกเลิก" ? { status: "cancelled" as const } : {}),
  }));
}

export type HistorySearch = { rows: HistRow[]; total: number; days: number; firstDay: string; lastDay: string; more: boolean };

/** q = a passport number (or part of it), or words of a name (Latin or Chinese). "" → the latest lines. */
export async function searchHistory(q: string, limit = 300): Promise<HistorySearch> {
  const days = await allDays();
  const kept = days.flatMap((d) => d.rows);
  const all = [...kept, ...(await jobRows())];
  const text = q.trim();
  const key = normPp(text);
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  let hit = all;
  if (text) {
    hit = all.filter((r) => {
      if (key.length >= 3 && /\d/.test(key) && (r.pp.includes(key) || (r.oldPp ?? "").includes(key))) return true;
      if (words.every((w) => r.name.includes(w))) return true;
      return !!r.cn && r.cn.includes(text);
    });
    // everything else on record for the same passports (a name typed differently, a job under another spelling)
    const pps = new Set(hit.flatMap((r) => [r.pp, r.oldPp ?? ""]).filter(Boolean));
    if (pps.size && pps.size <= 40) hit = all.filter((r) => hit.includes(r) || (r.pp && pps.has(r.pp)) || (r.oldPp && pps.has(r.oldPp)));
  }
  hit.sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name));
  const sorted = days.map((d) => d.day).sort();
  return { rows: hit.slice(0, limit), total: kept.length, days: days.length, firstDay: sorted[0] ?? "", lastDay: sorted[sorted.length - 1] ?? "", more: hit.length > limit };
}

// ---------- returning customers ----------
const liveRow = (r: HistRow) => r.status !== "cancelled" && r.status !== "moved";

export type Seen = { n: number; last: string; lastJob: string };
/** For each passport: how many earlier working days it was served on (before `before`), and the latest of them. */
export async function seenBefore(pps: string[], before: string): Promise<Record<string, Seen>> {
  const want = new Set(pps.map(normPp).filter((p) => p.length >= 5));
  const out: Record<string, Seen> = {};
  if (!want.size) return out;
  const all = [...(await allDays()).flatMap((d) => d.rows), ...(await jobRows())].filter((r) => liveRow(r) && r.day < before);
  const days = new Map<string, Set<string>>();
  for (const r of all) for (const k of [r.pp, r.oldPp ?? ""]) {
    if (!k || !want.has(k)) continue;
    const set = days.get(k) ?? new Set<string>();
    set.add(`${r.day}|${r.job}`); days.set(k, set);
    if (!out[k] || r.day > out[k].last) out[k] = { n: 0, last: r.day, lastJob: r.job };
  }
  for (const [k, set] of days) out[k].n = set.size;
  return out;
}

export type RepeatCustomer = { pp: string; name: string; cn: string; agent: string; n: number; sale: number; first: string; last: string; lastJob: string };
export type DueRow = { pp: string; name: string; cn: string; agent: string; sub: string; job: string; day: string; until: string; left: number };
export type RepeatReport = {
  firstDay: string; lastDay: string; days: number;
  customers: number; repeaters: number; visits: number; sale: number; repeatSale: number;
  months: { month: string; newCust: number; oldCust: number; newSale: number; oldSale: number; jobs: number }[];
  top: RepeatCustomer[];
  due: DueRow[];
  agents: { agent: string; customers: number; repeaters: number }[];
};

/** New vs returning customers, value per customer, and who is due back but has no later job on record. */
export async function repeatReport(): Promise<RepeatReport> {
  const days = await allDays();
  const today = bkkToday();
  const rows = [...days.flatMap((d) => d.rows), ...(await jobRows())].filter((r) => liveRow(r) && r.pp && r.day <= today).sort((a, b) => a.day.localeCompare(b.day));
  // a new passport after ย้ายเล่ม is the same customer
  const alias = new Map<string, string>();
  for (const r of rows) if (r.oldPp && r.oldPp !== r.pp) alias.set(r.pp, alias.get(r.oldPp) ?? r.oldPp);
  const idOf = (r: HistRow) => alias.get(r.pp) ?? r.pp;

  const cust = new Map<string, { rows: HistRow[]; visitDays: Set<string> }>();
  const months = new Map<string, { month: string; newCust: Set<string>; oldCust: Set<string>; newSale: number; oldSale: number; jobs: number }>();
  for (const r of rows) {
    const id = idOf(r);
    const c = cust.get(id) ?? { rows: [], visitDays: new Set<string>() };
    const returning = c.rows.length > 0 && c.rows[0].day < r.day;      // served on an earlier day
    c.rows.push(r); c.visitDays.add(r.day); cust.set(id, c);
    const mk = r.day.slice(0, 7);
    const m = months.get(mk) ?? { month: mk, newCust: new Set<string>(), oldCust: new Set<string>(), newSale: 0, oldSale: 0, jobs: 0 };
    m.jobs++;
    if (returning) { m.oldCust.add(id); m.oldSale += r.sale ?? 0; } else { m.newCust.add(id); m.newSale += r.sale ?? 0; }
    months.set(mk, m);
  }
  const list: RepeatCustomer[] = [...cust.entries()].map(([pp, c]) => {
    const lastRow = c.rows[c.rows.length - 1];
    return { pp: lastRow.pp, name: lastRow.name, cn: lastRow.cn, agent: lastRow.agent, n: c.visitDays.size, sale: c.rows.reduce((s, r) => s + (r.sale ?? 0), 0), first: c.rows[0].day, last: lastRow.day, lastJob: lastRow.job };
  });
  const repeaters = list.filter((c) => c.n > 1);
  const repeatSale = [...cust.values()].filter((c) => c.visitDays.size > 1).reduce((s, c) => s + c.rows.filter((r) => r.day > c.rows[0].day).reduce((t, r) => t + (r.sale ?? 0), 0), 0);

  // due back: the latest job of a customer gives a stay that ends within the next 10 days or ended up to 14 days ago
  const due: DueRow[] = [];
  for (const c of cust.values()) {
    const lastRow = c.rows[c.rows.length - 1];
    if (!lastRow.until || lastRow.src === "job" || lastRow.src === "d90") continue;   // a stay that ends — not the next 90-day report date
    const left = Math.round((Date.parse(lastRow.until) - Date.parse(today)) / 86400000);
    if (left <= 10 && left >= -14) due.push({ pp: lastRow.pp, name: lastRow.name, cn: lastRow.cn, agent: lastRow.agent, sub: lastRow.sub, job: lastRow.job, day: lastRow.day, until: lastRow.until, left });
  }
  due.sort((a, b) => a.left - b.left);

  const agents = new Map<string, { agent: string; customers: number; repeaters: number }>();
  for (const c of list) { const a = agents.get(c.agent) ?? { agent: c.agent, customers: 0, repeaters: 0 }; a.customers++; if (c.n > 1) a.repeaters++; agents.set(c.agent, a); }
  const dayKeys = days.map((d) => d.day).sort();
  return {
    firstDay: dayKeys[0] ?? "", lastDay: dayKeys[dayKeys.length - 1] ?? "", days: days.length,
    customers: list.length, repeaters: repeaters.length, visits: list.reduce((s, c) => s + c.n, 0), sale: list.reduce((s, c) => s + c.sale, 0), repeatSale,
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-12).map((m) => ({ month: m.month, newCust: m.newCust.size, oldCust: m.oldCust.size, newSale: m.newSale, oldSale: m.oldSale, jobs: m.jobs })),
    top: [...repeaters].sort((a, b) => b.n - a.n || b.sale - a.sale).slice(0, 15),
    due: due.slice(0, 80),
    agents: [...agents.values()].sort((a, b) => b.customers - a.customers).slice(0, 12),
  };
}
