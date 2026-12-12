"use client";

// 🔁 ลูกค้าเก่า — new vs returning customers, value per customer, and who is due back.
// Reads the customer history (src/lib/history/store.ts) through POST /api/history { action: "repeat" }.
import { useEffect, useState } from "react";
import type { RepeatReport as Report } from "@/lib/history/store";

const money = (n: number) => Math.round(n).toLocaleString("en-US");
const dm = (d: string) => (d ? `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}` : "");
const dayTh = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

export default function RepeatReport() {
  const [d, setD] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!open || d) return;
    fetch("/api/history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "repeat" }) })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || "โหลดไม่สำเร็จ"); setD(j as Report); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [open, d]);

  function copyDue() {
    if (!d) return;
    const lines = d.due.map((x) => `${x.name}${x.cn ? ` ${x.cn}` : ""} · ${x.pp} · ${x.agent}${x.sub ? `/${x.sub}` : ""} · ครบ ${dayTh(x.until)} (${x.left < 0 ? `เกินมา ${-x.left} วัน` : x.left === 0 ? "วันนี้" : `อีก ${x.left} วัน`})`);
    void navigator.clipboard?.writeText(["⏰ ลูกค้าที่วันอยู่ใกล้ครบ ยังไม่มีงานใหม่", ...lines].join("\n"));
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section className="mb-3 rounded-xl border border-violet-200 bg-gradient-to-r from-violet-50 via-pink-50 to-amber-50 p-3">
      <button className="flex w-full items-center justify-between text-left" onClick={() => setOpen((o) => !o)}>
        <h2 className="text-sm font-bold text-violet-800">🔁 ลูกค้าเก่า · มูลค่าซื้อซ้ำ</h2>
        <span className="text-xs text-violet-600">{open ? "ซ่อน ▲" : "เปิดดู ▼"}</span>
      </button>
      {open && error && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {open && !d && !error && <p className="mt-2 text-sm text-slate-400">กำลังคำนวณจากประวัติลูกค้า…</p>}
      {open && d && (
        <div className="mt-2 space-y-3">
          <p className="text-[11px] text-slate-500">จากประวัติ {d.days} วัน ({dayTh(d.firstDay)} – {dayTh(d.lastDay)}) + งานวีซ่ายาว · นับคนด้วยเลขพาส · ลูกค้าเก่า = เคยมาใช้บริการในวันก่อนหน้า{d.days < 45 ? " · ประวัติยังสั้น ตัวเลขซื้อซ้ำจะชัดขึ้นเมื่อเก็บครบ 1–2 เดือน" : ""}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl bg-white/80 p-2.5"><div className="text-[11px] text-slate-500">ลูกค้าทั้งหมด</div><div className="text-lg font-bold text-slate-800">{money(d.customers)} <span className="text-xs font-normal">คน</span></div></div>
            <div className="rounded-xl bg-white/80 p-2.5"><div className="text-[11px] text-slate-500">กลับมาซ้ำ</div><div className="text-lg font-bold text-violet-700">{money(d.repeaters)} <span className="text-xs font-normal">คน · {pct(d.repeaters, d.customers)}</span></div></div>
            <div className="rounded-xl bg-white/80 p-2.5"><div className="text-[11px] text-slate-500">ยอดขายจากการซื้อซ้ำ</div><div className="text-lg font-bold text-emerald-700">{money(d.repeatSale)}</div><div className="text-[11px] text-slate-500">{pct(d.repeatSale, d.sale)} ของยอดขาย</div></div>
            <div className="rounded-xl bg-white/80 p-2.5"><div className="text-[11px] text-slate-500">เฉลี่ยต่อลูกค้า</div><div className="text-lg font-bold text-amber-700">{money(d.customers ? d.sale / d.customers : 0)}</div><div className="text-[11px] text-slate-500">{d.customers ? (d.visits / d.customers).toFixed(2) : "0"} ครั้ง/คน</div></div>
          </div>

          <div className="overflow-x-auto rounded-xl bg-white/80">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500"><tr><th className="px-2 py-1.5">เดือน</th><th className="px-2 py-1.5 text-right">ลูกค้าใหม่</th><th className="px-2 py-1.5 text-right">ลูกค้าเก่า</th><th className="px-2 py-1.5 text-right">ยอดขายลูกค้าใหม่</th><th className="px-2 py-1.5 text-right">ยอดขายลูกค้าเก่า</th><th className="px-2 py-1.5 text-right">สัดส่วนเก่า</th></tr></thead>
              <tbody>
                {[...d.months].reverse().map((m) => (
                  <tr key={m.month} className="border-t border-slate-100">
                    <td className="px-2 py-1.5 font-medium text-slate-700">{TH_MONTH[+m.month.slice(5, 7) - 1]} {+m.month.slice(0, 4) + 543}</td>
                    <td className="px-2 py-1.5 text-right">{m.newCust}</td>
                    <td className="px-2 py-1.5 text-right font-semibold text-violet-700">{m.oldCust}</td>
                    <td className="px-2 py-1.5 text-right">{money(m.newSale)}</td>
                    <td className="px-2 py-1.5 text-right font-semibold text-emerald-700">{money(m.oldSale)}</td>
                    <td className="px-2 py-1.5 text-right">{pct(m.oldSale, m.oldSale + m.newSale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl bg-white/80 p-2.5">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-amber-800">⏰ วันอยู่ใกล้ครบ ยังไม่มีงานใหม่ ({d.due.length} คน)</h3>
              {d.due.length > 0 && <button className="rounded-full bg-amber-400 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-500" onClick={copyDue}>{copied ? "คัดลอกแล้ว ✓" : "📋 คัดลอกรายชื่อ"}</button>}
            </div>
            <p className="mb-1 text-[11px] text-slate-500">งานล่าสุดของลูกค้าให้อยู่ได้ถึงวันที่ครบภายใน 10 วันข้างหน้า หรือเลยมาไม่เกิน 14 วัน · ไม่รวมคนที่จองล่วงหน้าไว้ในบอร์ดวันข้างหน้า</p>
            <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto text-sm">
              {d.due.map((x) => (
                <div key={x.pp} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
                  <span className={`w-20 rounded-full px-2 py-0.5 text-center text-xs font-bold ${x.left < 0 ? "bg-rose-100 text-rose-700" : x.left <= 3 ? "bg-amber-200 text-amber-900" : "bg-sky-100 text-sky-800"}`}>{x.left < 0 ? `เกิน ${-x.left} วัน` : x.left === 0 ? "วันนี้" : `อีก ${x.left} วัน`}</span>
                  <span className="font-semibold text-slate-800">{x.name}</span>
                  {x.cn && <span className="text-slate-600">{x.cn}</span>}
                  <span className="font-mono text-xs text-slate-500">{x.pp}</span>
                  <span className="text-slate-600">{x.agent}{x.sub ? ` · ${x.sub}` : ""}</span>
                  <span className="ml-auto text-xs text-slate-500">{x.job} {dm(x.day)} → ครบ {dm(x.until)}</span>
                </div>
              ))}
              {d.due.length === 0 && <p className="py-3 text-center text-slate-400">ยังไม่มีใครเข้าเกณฑ์</p>}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-white/80 p-2.5">
              <h3 className="mb-1 text-sm font-semibold text-violet-800">🏅 ลูกค้าที่มาบ่อยสุด</h3>
              <div className="divide-y divide-slate-100 text-sm">
                {d.top.map((c) => (
                  <div key={c.pp} className="flex flex-wrap items-center gap-x-2 py-1">
                    <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-800">{c.n} ครั้ง</span>
                    <span className="font-medium text-slate-800">{c.name}</span>{c.cn && <span className="text-slate-500">{c.cn}</span>}
                    <span className="ml-auto text-xs text-slate-500">{c.agent} · {money(c.sale)}</span>
                  </div>
                ))}
                {d.top.length === 0 && <p className="py-3 text-center text-slate-400">ยังไม่มีลูกค้าที่มาซ้ำในประวัติ</p>}
              </div>
            </div>
            <div className="rounded-xl bg-white/80 p-2.5">
              <h3 className="mb-1 text-sm font-semibold text-sky-800">🤝 ลูกค้าซ้ำตามเอเจนซี่</h3>
              <div className="divide-y divide-slate-100 text-sm">
                {d.agents.map((a) => (
                  <div key={a.agent} className="flex items-center gap-2 py-1">
                    <span className="font-medium text-slate-800">{a.agent}</span>
                    <span className="ml-auto text-xs text-slate-600">{a.customers} คน · ซ้ำ {a.repeaters} ({pct(a.repeaters, a.customers)})</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
