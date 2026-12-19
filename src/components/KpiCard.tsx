"use client";

// 🎯 KPI ของเตย — success measured by more than sales: profit per hour worked.
// The hours are typed in by the owner (one number a day); profit comes from the dashboard's own figures;
// the fixed monthly costs (rent, wages, internet …) are a short list kept here and spread evenly over the days of each month.
import { useEffect, useMemo, useState } from "react";
import type { DaySummary } from "@/lib/stats/daily";

const money = (n: number) => Math.round(n).toLocaleString("en-US");
const TH_DOW = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const bkkToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const label = (d: string) => `${TH_DOW[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

type Cost = { id: string; label: string; amount: number };
const daysInMonth = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate();
/** Fixed costs that fall on the calendar days from..to (not after today): each day carries monthly ÷ days of its month. */
function fixedFor(from: string, to: string, monthly: number): number {
  if (!monthly || !from || !to) return 0;
  const end = to > bkkToday() ? bkkToday() : to;
  let sum = 0;
  for (let d = from; d <= end; d = addDays(d, 1)) sum += monthly / daysInMonth(d);
  return sum;
}

function measure(days: DaySummary[], hours: Record<string, number>) {
  // only days with hours typed in count — a day without them would make the hourly figure look better than it is
  const used = days.filter((d) => hours[d.day] > 0);
  const h = used.reduce((s, d) => s + hours[d.day], 0), profit = used.reduce((s, d) => s + d.profit, 0), people = used.reduce((s, d) => s + d.people, 0);
  return { h, profit, people, n: used.length, perHour: h ? profit / h : 0, missing: days.filter((d) => !(hours[d.day] > 0) && (d.people > 0 || d.profit !== 0)).length };
}

export default function KpiCard({ days, prev, rangeLabel, prevLabel, from, to, prevFrom, prevTo }: { days: DaySummary[]; prev: DaySummary[] | null; rangeLabel: string; prevLabel: string; from: string; to: string; prevFrom: string; prevTo: string }) {
  const [hours, setHours] = useState<Record<string, number> | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState("");
  const [costs, setCosts] = useState<Cost[]>([]);
  const [edit, setEdit] = useState<{ id: string; label: string; amount: string }[] | null>(null);   // null = list closed
  useEffect(() => {
    fetch("/api/kpi", { cache: "no-store" }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || "โหลดไม่สำเร็จ"); setHours(j.hours ?? {}); setCosts(j.costs ?? []); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const today = bkkToday();
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)), [today]);
  const now = useMemo(() => measure(days, hours ?? {}), [days, hours]);
  const was = useMemo(() => (prev ? measure(prev, hours ?? {}) : null), [prev, hours]);
  const monthly = costs.reduce((s, c) => s + c.amount, 0);
  const fixedNow = fixedFor(from, to, monthly), fixedWas = fixedFor(prevFrom, prevTo, monthly);
  const netNow = now.h ? (now.profit - fixedNow) / now.h : 0, netWas = was && was.h ? (was.profit - fixedWas) / was.h : 0;
  const main = monthly ? netNow : now.perHour, mainWas = monthly ? netWas : was?.perHour ?? 0;
  const delta = was && was.h > 0 && now.h > 0 && mainWas > 0 ? Math.round(((main - mainWas) / mainWas) * 100) : null;

  async function saveCosts() {
    if (!edit) return;
    setSaving("costs"); setError("");
    try {
      const r = await fetch("/api/kpi", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ costs: edit.map((c) => ({ id: c.id, label: c.label, amount: Number(c.amount.replace(/[^\d.]/g, "")) || 0 })) }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || "บันทึกไม่สำเร็จ");
      setCosts(j.costs ?? []); setEdit(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setSaving("");
  }
  const setRow = (i: number, patch: Partial<{ label: string; amount: string }>) => setEdit((rows) => (rows ?? []).map((r, k) => (k === i ? { ...r, ...patch } : r)));

  async function save(day: string) {
    const text = draft[day];
    if (text === undefined) return;
    setSaving(day); setError("");
    try {
      const r = await fetch("/api/kpi", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ day, hours: text.trim() === "" ? null : Number(text.replace(",", ".")) }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || "บันทึกไม่สำเร็จ");
      setHours(j.hours ?? {}); setDraft((d) => { const x = { ...d }; delete x[day]; return x; });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setSaving("");
  }

  return (
    <section className="mb-3 rounded-xl border border-teal-200 bg-gradient-to-r from-teal-50 via-sky-50 to-lime-50 p-3">
      <h2 className="text-sm font-bold text-teal-800">🎯 KPI ของเตย · กำไรต่อชั่วโมงทำงาน</h2>
      <p className="mt-0.5 text-[11px] text-slate-500">รายได้เท่าเดิมแต่ทำงานน้อยลง ก็คือโตขึ้น — กรอกชั่วโมงที่ทำงานจริงวันละครั้ง ระบบหารกับกำไรของวันนั้นให้</p>
      {error && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-sm text-rose-700">{error}</p>}

      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl bg-white/85 p-2.5">
          <div className="text-[11px] text-slate-500">{monthly ? "กำไรสุทธิต่อชั่วโมง" : "กำไรต่อชั่วโมง"} · {rangeLabel}</div>
          <div className={`text-xl font-bold ${main < 0 ? "text-rose-600" : "text-teal-700"}`}>{now.h ? money(main) : "–"} <span className="text-xs font-normal">บาท/ชม.</span></div>
          {delta !== null && <div className={`text-[11px] font-semibold ${delta >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)}% เทียบ{prevLabel} ({money(mainWas)})</div>}
          {monthly > 0 && now.h > 0 && <div className="text-[11px] text-slate-500">ก่อนหักค่าใช้จ่ายประจำ {money(now.perHour)}</div>}
        </div>
        <div className="rounded-xl bg-white/85 p-2.5"><div className="text-[11px] text-slate-500">ชั่วโมงทำงาน</div><div className="text-xl font-bold text-sky-700">{now.h ? now.h.toLocaleString("en-US") : "–"} <span className="text-xs font-normal">ชม. · {now.n} วัน</span></div><div className="text-[11px] text-slate-500">{now.n ? `เฉลี่ย ${(now.h / now.n).toFixed(1)} ชม./วัน` : ""}</div></div>
        <div className="rounded-xl bg-white/85 p-2.5"><div className="text-[11px] text-slate-500">{monthly ? "กำไรสุทธิ (หักค่าใช้จ่ายประจำ)" : "กำไรของวันที่กรอกชั่วโมง"}</div><div className={`text-xl font-bold ${now.profit - fixedNow < 0 ? "text-rose-600" : "text-emerald-700"}`}>{now.n ? money(now.profit - fixedNow) : "–"}</div><div className="text-[11px] text-slate-500">{now.n ? (monthly ? `กำไร ${money(now.profit)} − ประจำ ${money(fixedNow)}` : `${now.people} คน`) : ""}</div></div>
        <div className="rounded-xl bg-white/85 p-2.5"><div className="text-[11px] text-slate-500">ลูกค้าต่อชั่วโมง</div><div className="text-xl font-bold text-amber-700">{now.h ? (now.people / now.h).toFixed(1) : "–"} <span className="text-xs font-normal">คน/ชม.</span></div></div>
      </div>
      {now.missing > 0 && <p className="mt-1 text-[11px] text-amber-700">ช่วงนี้มี {now.missing} วันที่มีงานแต่ยังไม่ได้กรอกชั่วโมง — วันเหล่านั้นยังไม่ถูกนับ</p>}

      <div className="mt-2 rounded-xl bg-white/85 p-2.5">
        <div className="mb-1 text-xs font-semibold text-slate-600">⏱ ชั่วโมงทำงาน 7 วันล่าสุด (พิมพ์แล้วกด Enter หรือแตะที่อื่น = บันทึก · ใส่ทศนิยมได้ เช่น 7.5)</div>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {week.map((d) => (
            <label key={d} className="block text-center">
              <span className={`block text-[11px] ${d === today ? "font-bold text-teal-700" : "text-slate-500"}`}>{d === today ? "วันนี้" : label(d)}</span>
              <input
                className="mt-0.5 w-full rounded-lg border border-teal-200 bg-white px-1 py-1.5 text-center text-base font-semibold outline-none focus:ring-2 focus:ring-teal-300 disabled:opacity-50"
                inputMode="decimal" placeholder="–" disabled={hours === null || saving === d}
                value={draft[d] ?? (hours?.[d] !== undefined ? String(hours[d]) : "")}
                onChange={(e) => setDraft((x) => ({ ...x, [d]: e.target.value }))}
                onBlur={() => void save(d)}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="mt-2 rounded-xl bg-white/85 p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">💸 ค่าใช้จ่ายประจำ</span>
          <span className="text-sm font-bold text-rose-600">{money(monthly)} บาท/เดือน</span>
          {monthly > 0 && <span className="text-[11px] text-slate-500">≈ {money(monthly / daysInMonth(bkkToday()))} บาท/วัน · {costs.map((c) => `${c.label} ${money(c.amount)}`).join(" · ")}</span>}
          {!edit && <button className="ml-auto rounded-full bg-teal-500 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-600" onClick={() => setEdit(costs.length ? costs.map((c) => ({ id: c.id, label: c.label, amount: String(c.amount) })) : [{ id: `c${Date.now().toString(36)}`, label: "", amount: "" }])}>{costs.length ? "✏️ แก้ไข" : "＋ ใส่รายการ"}</button>}
        </div>
        {edit && (
          <div className="mt-2 space-y-1.5">
            {edit.map((r, i) => (
              <div key={r.id} className="flex items-center gap-2">
                <input className="min-w-0 flex-1 rounded-lg border border-teal-200 px-2 py-1.5 text-sm" placeholder="รายการ เช่น ค่าเช่า / เงินเดือนพนักงาน / ค่าเน็ต" value={r.label} onChange={(e) => setRow(i, { label: e.target.value })} />
                <input className="w-28 rounded-lg border border-teal-200 px-2 py-1.5 text-right text-sm" inputMode="numeric" placeholder="บาท/เดือน" value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} />
                <button className="text-sm text-rose-500" onClick={() => setEdit((rows) => (rows ?? []).filter((_, k) => k !== i))}>ลบ</button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button className="rounded-full bg-white px-3 py-1 text-xs ring-1 ring-teal-200" onClick={() => setEdit((rows) => [...(rows ?? []), { id: `c${Date.now().toString(36)}`, label: "", amount: "" }])}>＋ เพิ่มรายการ</button>
              <button className="rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50" disabled={saving === "costs"} onClick={() => void saveCosts()}>{saving === "costs" ? "กำลังบันทึก…" : "บันทึก"}</button>
              <button className="rounded-full bg-white px-3 py-1 text-xs ring-1 ring-slate-200" onClick={() => setEdit(null)}>ยกเลิก</button>
            </div>
            <p className="text-[11px] text-slate-500">ใส่เป็นยอดต่อเดือน ระบบเฉลี่ยเป็นรายวัน (ทุกวันในเดือน รวมวันหยุด) แล้วหักออกจากกำไรของช่วงที่เลือก · รายการที่จ่ายรายปี ให้หาร 12 ก่อนใส่</p>
          </div>
        )}
      </div>
    </section>
  );
}
