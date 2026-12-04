"use client";
// 💵 เคลียร์ยอดเจ้าหน้าที่ — the 90-day reports that came back on one day, as a list to settle
// with the officer. Settling with the officer follows the day the results came back; the
// agent's book may already be locked by then, in which case those results are charged to the
// agent on the next day — the list shows both, so the two can be reconciled.
import { useEffect, useMemo, useState } from "react";
import { bkkDay, dayLabelTh, finishedAt, type D90Board } from "@/lib/d90/types";

const hm = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(11, 16);
const nextDay = (d: string) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const money = (n: number) => n.toLocaleString("en-US");
type Scope = "all" | "after" | "before";

export default function D90Settle({ board, copyText }: { board: D90Board; copyText: (text: string, okMsg: string) => Promise<void> | void }) {
  const [day, setDay] = useState(() => bkkDay(Date.now()));
  const [closedAt, setClosedAt] = useState<number | null>(null);   // when the agent's book was locked that day
  const [cut, setCut] = useState("");                               // HH:MM typed by hand, when the book is not locked
  const [scope, setScope] = useState<Scope>("all");
  const [cost, setCost] = useState(500);

  useEffect(() => {
    let off = false;
    setClosedAt(null);
    fetch(`/api/ledger?book=ARTAO&from=${day}&to=${day}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j: { days?: { day: string; closedAt?: string }[] } | null) => {
      const c = j?.days?.find((x) => x.day === day)?.closedAt;
      const ms = c ? Date.parse(c) : 0;
      if (!off) { const same = ms && bkkDay(ms) === day; setClosedAt(same ? ms : null); if (same) setScope("after"); else setScope("all"); }
    }).catch(() => {});
    fetch(`/api/stats?from=${day}&to=${day}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j: { pricing?: { cost?: { d90?: number } } } | null) => { if (!off && j?.pricing?.cost?.d90) setCost(j.pricing.cost.d90); }).catch(() => {});
    return () => { off = true; };
  }, [day]);

  const cutMs = useMemo(() => {
    if (closedAt) return closedAt;
    if (/^\d{2}:\d{2}$/.test(cut)) return Date.parse(`${day}T${cut}:00+07:00`);
    return null;
  }, [closedAt, cut, day]);

  const all = useMemo(() => board.cases.filter((c) => { const t = finishedAt(c); return !!t && bkkDay(t) === day; }).sort((a, b) => finishedAt(a) - finishedAt(b)), [board, day]);
  const isAfter = (ts: number) => cutMs !== null && ts > cutMs;
  const rows = all.filter((c) => scope === "all" || (scope === "after" ? isAfter(finishedAt(c)) : !isAfter(finishedAt(c))));
  const nAfter = all.filter((c) => isAfter(finishedAt(c))).length;
  const orphans = board.orphanSlips.filter((s) => bkkDay(s.ts) === day).length;
  const scopeLabel = scope === "all" ? "ทั้งวัน" : scope === "after" ? `หลังตัดยอด ${cutMs ? hm(cutMs) : ""}` : `ก่อนตัดยอด ${cutMs ? hm(cutMs) : ""}`;

  const text = () => [
    `💵 เคลียร์ยอด 90 วัน · ${dayLabelTh(day)} · ${scopeLabel}`,
    `${rows.length} คน × ${money(cost)} = ${money(rows.length * cost)} บาท`,
    "",
    ...rows.map((c, i) => `${i + 1}. ${[c.passport.name || "(อ่านชื่อไม่ออก)", c.passport.cn, c.passport.passportNo].filter(Boolean).join(" ")} · ${hm(finishedAt(c))}`),
  ].join("\n");

  function csv() {
    const esc = (v: string | number) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["ลำดับ", "เวลาที่ใบผลเข้า", "ชื่อ", "ชื่อจีน", "เลขพาสปอร์ต", "รายงานตัวครั้งถัดไป", "ลงบัญชีอาเต่าวันที่", "ต้นทุนเจ้าหน้าที่"],
      ...rows.map((c, i) => [i + 1, hm(finishedAt(c)), c.passport.name, c.passport.cn ?? "", c.passport.passportNo, (c.slip?.nextDue ?? ""), dm(isAfter(finishedAt(c)) ? nextDay(day) : day), cost]),
      ["", "", `รวม ${rows.length} คน`, "", "", "", "", rows.length * cost]];
    const blob = new Blob(["﻿" + lines.map((l) => l.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `90วัน-เคลียร์เจ้าหน้าที่-${day}${scope === "all" ? "" : scope === "after" ? "-หลังตัดยอด" : "-ก่อนตัดยอด"}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const chip = (k: Scope, label: string) => (
    <button key={k} type="button" onClick={() => setScope(k)} className={`rounded-full px-3 py-1.5 text-sm font-bold ${scope === k ? "bg-violet-500 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{label}</button>
  );

  return (
    <section className="mt-4 rounded-2xl bg-gradient-to-r from-violet-50 via-sky-50 to-emerald-50 p-4 print:bg-white print:p-0">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-extrabold text-slate-800">💵 เคลียร์ยอดเจ้าหน้าที่ · 90 วัน</h2>
        <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="rounded-xl border-2 border-white bg-white px-2 py-1 text-sm font-semibold print:hidden" aria-label="วันที่ใบผลเข้า" />
        <span className="hidden text-sm font-semibold print:inline">{dayLabelTh(day)} · {scopeLabel}</span>
      </div>
      <p className="mt-1 text-sm text-slate-600 print:hidden">
        {closedAt ? <>บัญชีอาเต่าวันนี้ตัดยอดแล้วเมื่อ <b>{hm(closedAt)}</b> — ใบผลที่เข้าหลังจากนั้นจะไปลงบัญชีอาเต่าวันที่ <b>{dm(nextDay(day))}</b></> : <>บัญชีอาเต่าวันนี้ยังไม่ตัดยอด — ใส่เวลาแบ่งรอบเองได้ (ไม่ใส่ = ทั้งวัน)</>}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2 print:hidden">
        {chip("all", `ทั้งวัน (${all.length})`)}
        {cutMs !== null && chip("after", `หลังตัดยอด (${nAfter})`)}
        {cutMs !== null && chip("before", `ก่อนตัดยอด (${all.length - nAfter})`)}
        {!closedAt && <label className="flex items-center gap-1 text-sm text-slate-600">แบ่งรอบที่เวลา <input type="time" value={cut} onChange={(e) => setCut(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm" /></label>}
        <label className="ml-auto flex items-center gap-1 text-sm text-slate-600">ต้นทุน/คน <input type="number" value={cost} onChange={(e) => setCost(Math.max(0, Number(e.target.value) || 0))} className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-sm font-semibold" /></label>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-white p-2"><div className="text-xs text-slate-500">จำนวน ({scopeLabel})</div><div className="text-xl font-extrabold text-violet-700">{rows.length} คน</div></div>
        <div className="rounded-xl bg-white p-2"><div className="text-xs text-slate-500">ต้นทุน/คน</div><div className="text-xl font-extrabold text-slate-700">{money(cost)}</div></div>
        <div className="rounded-xl bg-white p-2"><div className="text-xs text-slate-500">ยอดเคลียร์เจ้าหน้าที่</div><div className="text-xl font-extrabold text-emerald-700">{money(rows.length * cost)}</div></div>
      </div>

      <div className="mt-2 flex flex-wrap gap-2 print:hidden">
        <button type="button" disabled={!rows.length} onClick={() => void copyText(text(), "คัดลอกรายชื่อแล้ว")} className="rounded-full bg-violet-500 px-4 py-1.5 text-sm font-bold text-white disabled:opacity-40">📋 คัดลอกรายชื่อ</button>
        <button type="button" disabled={!rows.length} onClick={csv} className="rounded-full bg-emerald-500 px-4 py-1.5 text-sm font-bold text-white disabled:opacity-40">⬇ Excel (.csv)</button>
        <button type="button" disabled={!rows.length} onClick={() => window.print()} className="rounded-full bg-white px-4 py-1.5 text-sm font-bold text-slate-700 ring-1 ring-slate-200 disabled:opacity-40">🖨 พิมพ์</button>
      </div>

      {rows.length === 0 ? <p className="mt-4 text-center text-sm text-slate-500">ไม่มีใบผล 90 วันที่จับคู่แล้วในช่วงนี้</p> : (
        <div className="mt-3 overflow-x-auto rounded-xl bg-white p-2">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-400"><th className="w-8">#</th><th>เวลา</th><th>ชื่อ</th><th>Passport</th><th>ครั้งถัดไป</th><th>ลงบัญชีอาเต่า</th></tr></thead>
            <tbody>
              {rows.map((c, i) => {
                const late = isAfter(finishedAt(c));
                return (
                  <tr key={c.passport.id} className="border-t border-slate-100">
                    <td className="py-1 text-slate-400">{i + 1}</td>
                    <td className="tabular-nums text-slate-600">{hm(finishedAt(c))}</td>
                    <td className="font-semibold text-slate-800">{c.passport.name || "⚠️ อ่านชื่อไม่ออก"} <span className="font-normal text-slate-500">{c.passport.cn}</span></td>
                    <td className="font-mono text-xs">{c.passport.passportNo}</td>
                    <td className="text-xs text-slate-600">{c.slip ? c.slip.nextDue : <span className="rounded bg-slate-100 px-1 text-slate-500">☑️ ปิดงานเอง</span>}</td>
                    <td><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${late ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{dm(late ? nextDay(day) : day)}{late ? " (หลังตัดยอด)" : ""}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {orphans > 0 && <p className="mt-2 text-xs font-semibold text-amber-700 print:hidden">⚠️ วันนี้ยังมีใบผลที่ไม่ได้จับคู่กับพาสปอร์ตอีก {orphans} ใบ (ยังไม่นับในรายการนี้) — ดูที่แท็บ "ใบไม่จับคู่"</p>}
    </section>
  );
}
