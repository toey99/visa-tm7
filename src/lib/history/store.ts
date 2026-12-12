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
import { jobsInRange } from "@/lib/jobs/store";
import { OFFICES, OFFICE_IDS, type OfficeId } from "@/lib/offices";

export type HistRow = {
  day: string;              // YYYY-MM-DD the work was done
  src: "days" | "run" | "job";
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
  status?: "cancelled" | "moved" | "noshow";
};
export type DayHistory = { day: string; rows: HistRow[]; builtAt: string };

const path = (day: string) => `history/${day}.json`;
const toKey = (day: string) => `${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}`;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : 0; };
export const normPp = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const bkkToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

async function boardRows(ns: "days" | "run", day: string, office: OfficeId): Promise<HistRow[]> {
  const folder = boardFolder(ns, toKey(day), office);
  const m = await loadManifest(ns, toKey(day), office, folder);
  if (!m) return [];
  const recs = await readRecords(folder, Object.keys(m.entries));
  const past = day < bkkToday();
  const out: HistRow[] = [];
  for (const p of recs) {
    const f = (p.fields ?? {}) as Record<string, unknown>;
    const pp = normPp(str(f.passportNo));
    const name = [str(f.lastName), str(f.firstName)].filter(Boolean).join(" ").toUpperCase();
    if (!pp && !name) continue;                     // an empty card
    const job = ns === "run" ? (f.run === "RUN30" ? "Visa run + ต่อ 30 วัน" : "Visa run")
      : f.transfer && f.transferOnly ? "ย้ายเล่ม"
      : `${office.startsWith("VFS") ? "VFS" : office === "TR_BANGKOK" ? "ต่อ 30 วัน (TR)" : "ต่อ 30 วัน"}${f.transfer ? " + ย้ายเล่ม" : ""}`;
    const oldPp = normPp(str(f.oldPassportNo));
    out.push({
      day, src: ns, office: OFFICES[office].label, job, pp, ...(oldPp ? { oldPp } : {}), name, cn: str(f.chineseName), nat: str(f.nationality).toUpperCase(),
      agent: str(f.agent) || "ลูกค้าตรง", sub: str(f.subAgent),
      collect: f.pay === "collect" ? num(f.amount) : 0, paid: num(f.paidAmount), how: str(f.paidHow),
      ...(f.vip ? { vip: true } : {}),
      ...(p.cancelled ? { status: "cancelled" as const } : p.movedTo ? { status: "moved" as const } : past && !p.arrived && ns === "days" ? { status: "noshow" as const } : {}),
    });
  }
  return out;
}

export async function buildDayHistory(day: string): Promise<DayHistory> {
  const parts = await Promise.all([
    ...OFFICE_IDS.filter((o) => o !== "CHIANG_SAEN").map((o) => boardRows("days", day, o)),
    ...OFFICE_IDS.map((o) => boardRows("run", day, o)),
  ]);
  return { day, rows: parts.flat(), builtAt: new Date().toISOString() };
}

/** Store the day's lines. An empty result never replaces what is already kept (the boards may have been purged since). */
export async function snapshotHistory(day: string): Promise<number> {
  const h = await buildDayHistory(day);
  if (!h.rows.length) return 0;
  await blobPut(path(day), JSON.stringify(h), "application/json");
  return h.rows.length;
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
    agent: j.agent || "ลูกค้าตรง", sub: "", collect: j.collect ?? 0, paid: j.collected ? j.collect ?? 0 : 0, how: j.collected ? "cash" : "",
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
