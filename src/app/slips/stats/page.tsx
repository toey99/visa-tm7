"use client";

// =============================================================
// /slips/stats — 📊 สถิติเงินโอนเข้า (per day / week / month)
// =============================================================
// How much came in by bank transfer and how many transfers, from every slip
// room plus hand-entered ledger lines that carry a slip picture. Days are the
// accounting rounds the slips were filed under (same as the closing ledger).

import { useEffect, useMemo, useState } from "react";
import { addDays, dayShort, dayTh, money } from "@/lib/slips/types";

type Row = { day: string; who: string; inAmt: number; inN: number; outAmt: number; outN: number };
type Data = { from: string; to: string; today: string; rows: Row[] };
type Group = "day" | "week" | "month";
type Span = "this" | "last" | "m3" | "m6";

const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_DOW = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const dow = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const monday = (day: string) => addDays(day, -((dow(day) + 6) % 7));
const bkkToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const monthStart = (day: string, back: number) => { const y = +day.slice(0, 4), m = +day.slice(5, 7) - 1 - back; const d = new Date(Date.UTC(y, m, 1)); return d.toISOString().slice(0, 10); };
const TINT = ["bg-sky-100 text-sky-800", "bg-violet-100 text-violet-800", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-800", "bg-teal-100 text-teal-800"];

export default function SlipStatsPage() {
  const [span, setSpan] = useState<Span>("this");
  const [group, setGroup] = useState<Group>("day");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    const today = bkkToday();
    const from = span === "this" ? monthStart(today, 0) : span === "last" ? monthStart(today, 1) : span === "m3" ? monthStart(today, 2) : monthStart(today, 5);
    const to = span === "last" ? addDays(monthStart(today, 0), -1) : today;
    setLoading(true); setError("");
    fetch(`/api/slips/stats?from=${from}&to=${to}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || "โหลดไม่สำเร็จ"); if (alive) setData(j as Data); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [span]);

  const view = useMemo(() => {
    const rows = data?.rows ?? [];
    const whos = [...new Set(rows.filter((r) => r.inN > 0).map((r) => r.who))];
    const keyOf = (d: string) => (group === "day" ? d : group === "week" ? monday(d) : d.slice(0, 7));
    const map = new Map<string, { key: string; amt: number; n: number; out: number; outN: number; by: Record<string, { amt: number; n: number }> }>();
    for (const r of rows) {
      const k = keyOf(r.day);
      let g = map.get(k);
      if (!g) { g = { key: k, amt: 0, n: 0, out: 0, outN: 0, by: {} }; map.set(k, g); }
      g.amt += r.inAmt; g.n += r.inN; g.out += r.outAmt; g.outN += r.outN;
      if (r.inN > 0) { const b = (g.by[r.who] ??= { amt: 0, n: 0 }); b.amt += r.inAmt; b.n += r.inN; }
    }
    const groups = [...map.values()].filter((g) => g.n > 0 || g.outN > 0).sort((a, b) => b.key.localeCompare(a.key));
    const total = groups.reduce((s, g) => s + g.amt, 0), count = groups.reduce((s, g) => s + g.n, 0);
    const out = groups.reduce((s, g) => s + g.out, 0), outN = groups.reduce((s, g) => s + g.outN, 0);
    const byWho = whos.map((w) => ({ who: w, amt: rows.filter((r) => r.who === w).reduce((s, r) => s + r.inAmt, 0), n: rows.filter((r) => r.who === w).reduce((s, r) => s + r.inN, 0) }));
    const dayTotals = new Map<string, number>();
    for (const r of rows) if (r.inN > 0) dayTotals.set(r.day, (dayTotals.get(r.day) ?? 0) + r.inAmt);
    const best = [...dayTotals.entries()].sort((a, b) => b[1] - a[1])[0];
    return { whos, groups, total, count, out, outN, byWho, days: dayTotals.size, best, max: Math.max(1, ...groups.map((g) => g.amt)) };
  }, [data, group]);

  const label = (k: string) => {
    if (group === "day") return `${TH_DOW[dow(k)]} ${dayShort(k)}`;
    if (group === "week") { const end = addDays(k, 6); return `${dayShort(k)} – ${dayShort(end)}`; }
    return `${TH_MONTH[+k.slice(5, 7) - 1]} ${+k.slice(0, 4) + 543}`;
  };
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-semibold transition ${on ? "bg-emerald-500 text-white shadow" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-emerald-50"}`;

  function copyText() {
    const head = `💰 เงินโอนเข้า ${data ? `${dayTh(data.from)} – ${dayTh(data.to)}` : ""}`;
    const lines = [...view.groups].reverse().filter((g) => g.n > 0).map((g) => `${label(g.key)} · ${money(g.amt)} บาท · ${g.n} ครั้ง`);
    void navigator.clipboard?.writeText([head, ...lines, `รวม ${money(view.total)} บาท · ${view.count} ครั้ง`].join("\n"));
  }

  return (
    <main className="mx-auto max-w-4xl px-3 pb-16 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-800">📊 สถิติเงินโอนเข้า</h1>
        <a href="/slips" className="rounded-full bg-white px-3 py-1.5 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">← ห้องสลิป</a>
      </div>
      <p className="mt-1 text-xs text-slate-500">นับจากสลิปในห้องสลิปทุกเอเจนต์ และรายการเงินโอนที่แนบสลิปในบัญชีเอเจนต์ · วันที่ = รอบบัญชีที่สลิปถูกลงไว้</p>

      <div className="mt-3 flex flex-wrap gap-2">
        {([["this", "เดือนนี้"], ["last", "เดือนก่อน"], ["m3", "3 เดือน"], ["m6", "6 เดือน"]] as [Span, string][]).map(([k, t]) => <button key={k} className={chip(span === k)} onClick={() => setSpan(k)}>{t}</button>)}
        <span className="mx-1 w-px self-stretch bg-slate-200" />
        {([["day", "รายวัน"], ["week", "รายสัปดาห์"], ["month", "รายเดือน"]] as [Group, string][]).map(([k, t]) => <button key={k} className={chip(group === k)} onClick={() => setGroup(k)}>{t}</button>)}
      </div>

      {error && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {loading && <p className="mt-3 text-sm text-slate-400">กำลังรวมยอดจากสลิป…</p>}

      {data && !loading && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-2xl bg-emerald-100 p-3"><div className="text-xs text-emerald-700">เงินโอนเข้ารวม</div><div className="text-xl font-bold text-emerald-900">{money(view.total)}</div><div className="text-[11px] text-emerald-700">บาท</div></div>
            <div className="rounded-2xl bg-sky-100 p-3"><div className="text-xs text-sky-700">จำนวนครั้ง</div><div className="text-xl font-bold text-sky-900">{view.count}</div><div className="text-[11px] text-sky-700">ครั้ง · ใน {view.days} วัน</div></div>
            <div className="rounded-2xl bg-violet-100 p-3"><div className="text-xs text-violet-700">เฉลี่ยต่อวันที่มีโอน</div><div className="text-xl font-bold text-violet-900">{money(view.days ? Math.round(view.total / view.days) : 0)}</div><div className="text-[11px] text-violet-700">บาท/วัน</div></div>
            <div className="rounded-2xl bg-amber-100 p-3"><div className="text-xs text-amber-700">วันที่เข้ามากสุด</div><div className="text-xl font-bold text-amber-900">{view.best ? money(view.best[1]) : "–"}</div><div className="text-[11px] text-amber-700">{view.best ? dayTh(view.best[0]) : ""}</div></div>
          </div>

          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            {view.byWho.map((w, i) => <span key={w.who} className={`rounded-full px-3 py-1 ${TINT[i % TINT.length]}`}>{w.who} · {money(w.amt)} · {w.n} ครั้ง</span>)}
            {view.outN > 0 && <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">✈ สำรองจ่ายแทน (ไม่นับเป็นเงินเข้า) · {money(view.out)} · {view.outN} ครั้ง</span>}
          </div>

          <div className="mt-4 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-emerald-50 text-left text-emerald-900">
                <tr>
                  <th className="px-3 py-2">{group === "day" ? "วัน" : group === "week" ? "สัปดาห์ (จ–อา)" : "เดือน"}</th>
                  {view.whos.map((w) => <th key={w} className="px-3 py-2 text-right">{w}</th>)}
                  <th className="px-3 py-2 text-right">รวมเงินเข้า</th>
                  <th className="px-3 py-2 text-right">ครั้ง</th>
                </tr>
              </thead>
              <tbody>
                {view.groups.filter((g) => g.n > 0).map((g) => (
                  <tr key={g.key} className="border-t border-slate-100">
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-700">{label(g.key)}</td>
                    {view.whos.map((w) => <td key={w} className="whitespace-nowrap px-3 py-2 text-right text-slate-600">{g.by[w] ? <>{money(g.by[w].amt)} <span className="text-[11px] text-slate-400">({g.by[w].n})</span></> : <span className="text-slate-300">–</span>}</td>)}
                    <td className="px-3 py-2 text-right">
                      <div className="font-bold text-emerald-800">{money(g.amt)}</div>
                      <div className="ml-auto mt-0.5 h-1.5 rounded-full bg-emerald-300" style={{ width: `${Math.max(4, Math.round((g.amt / view.max) * 100))}%` }} />
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">{g.n}</td>
                  </tr>
                ))}
                {view.count === 0 && <tr><td colSpan={view.whos.length + 3} className="px-3 py-6 text-center text-slate-400">ช่วงนี้ยังไม่มีสลิปเงินโอนเข้า</td></tr>}
              </tbody>
              {view.count > 0 && (
                <tfoot className="border-t-2 border-emerald-200 bg-emerald-50 font-bold text-emerald-900">
                  <tr>
                    <td className="px-3 py-2">รวม</td>
                    {view.whos.map((w) => { const b = view.byWho.find((x) => x.who === w); return <td key={w} className="whitespace-nowrap px-3 py-2 text-right">{money(b?.amt ?? 0)}</td>; })}
                    <td className="px-3 py-2 text-right">{money(view.total)}</td>
                    <td className="px-3 py-2 text-right">{view.count}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {view.count > 0 && <button className="mt-3 rounded-full bg-white px-3 py-1.5 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" onClick={copyText}>📋 คัดลอกเป็นข้อความ</button>}
        </>
      )}
    </main>
  );
}
