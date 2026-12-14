"use client";

// =============================================================
// /history — 🗄 ประวัติลูกค้า (look a customer up by passport number or name)
// =============================================================
// Reads the small permanent record kept by src/lib/history/store.ts: one line
// per person per working day (date, job, name, agency, money collected on
// site), plus the long-stay jobs. No pictures or forms are kept.

import { useEffect, useMemo, useState } from "react";

type Row = { day: string; src: "days" | "run" | "job" | "d90"; office: string; job: string; pp: string; oldPp?: string; name: string; cn: string; nat: string; agent: string; sub: string; collect: number; paid: number; how: string; vip?: boolean; status?: string; until?: string };
type Data = { rows: Row[]; total: number; days: number; firstDay: string; lastDay: string; more: boolean };

const dayTh = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
const money = (n: number) => Math.round(n).toLocaleString("en-US");
const JOB_TINT: Record<string, string> = { days: "bg-pink-100 text-pink-800", run: "bg-sky-100 text-sky-800", job: "bg-lime-100 text-lime-800", d90: "bg-amber-100 text-amber-800" };
const HOW: Record<string, string> = { cash: "เงินสด", transfer: "โอน", waiting: "รอโอน", agent: "จ่ายที่เอเจนต์" };
const STATUS: Record<string, string> = { cancelled: "ยกเลิก", moved: "ย้ายวัน", noshow: "ไม่ได้ติ๊กมา" };

export default function HistoryPage() {
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  async function search(text: string) {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: text }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || "ค้นไม่สำเร็จ");
      setData(j as Data); setAsked(text);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }
  useEffect(() => { void search(""); }, []);

  async function collect() {
    setBusy(true); setError(""); setNote("");
    try {
      const r = await fetch("/api/history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "collect" }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || "เก็บไม่สำเร็จ");
      const n = Object.values(j.saved as Record<string, number>).reduce((s, x) => s + x, 0);
      setNote(`เก็บประวัติแล้ว ${Object.keys(j.saved).length} วัน · ${n} รายการ`);
      await search(asked);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }

  // one card per customer (passport number; a line with no number stands alone under its name)
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of data?.rows ?? []) { const k = r.pp || `name:${r.name}`; map.set(k, [...(map.get(k) ?? []), r]); }
    return [...map.values()];
  }, [data]);

  return (
    <main className="mx-auto max-w-4xl px-3 pb-16 pt-4">
      <h1 className="text-xl font-bold text-slate-800">🗄 ประวัติลูกค้า</h1>
      <p className="mt-1 text-xs text-slate-500">เก็บเฉพาะข้อความ (วันที่ทำงาน · งาน · ชื่อ · เลขพาส · เอเจนซี่ · ยอดเก็บหน้างาน) — ไม่เก็บรูปหรือไฟล์ จึงอยู่ได้ยาวแม้บอร์ดงานถูกล้างทุกสัปดาห์</p>

      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(q); }}>
        <input className="min-w-0 flex-1 rounded-2xl border border-violet-200 bg-white px-4 py-2.5 text-base outline-none focus:ring-2 focus:ring-violet-300" placeholder="เลขพาสปอร์ต หรือ ชื่อ / 中文名" value={q} onChange={(e) => setQ(e.target.value)} autoCapitalize="characters" />
        <button className="rounded-2xl bg-violet-500 px-5 py-2.5 font-semibold text-white hover:bg-violet-600 disabled:opacity-50" disabled={busy}>{busy ? "…" : "ค้นหา"}</button>
      </form>

      {data && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="rounded-full bg-violet-50 px-3 py-1 text-violet-700">ในคลัง {money(data.total)} รายการ · {data.days} วัน{data.firstDay ? ` · ${dayTh(data.firstDay)} – ${dayTh(data.lastDay)}` : ""}</span>
          <button className="rounded-full bg-white px-3 py-1 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50" disabled={busy} onClick={() => void collect()}>⬇️ เก็บประวัติจากบอร์ดสัปดาห์นี้ + งาน 90 วัน ตอนนี้</button>
          {note && <span className="text-emerald-600">{note}</span>}
        </div>
      )}
      {error && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {data && (
        <>
          <p className="mt-4 text-sm font-semibold text-slate-600">{asked ? `พบ ${groups.length} คน · ${data.rows.length} รายการ${data.more ? " (แสดงบางส่วน — พิมพ์ให้เจาะจงขึ้น)" : ""}` : "รายการล่าสุด"}</p>
          <div className="mt-2 space-y-3">
            {groups.map((rows) => {
              const h = rows[0];
              const live = rows.filter((r) => r.status !== "cancelled" && r.status !== "moved");
              return (
                <div key={`${h.pp}|${h.name}|${h.day}`} className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-base font-bold text-slate-800">{h.name || "(ไม่มีชื่อ)"}</span>
                    {h.cn && <span className="text-slate-600">{h.cn}</span>}
                    {h.pp && <span className="rounded-full bg-violet-100 px-2 py-0.5 font-mono text-sm text-violet-800">{h.pp}</span>}
                    {h.nat && <span className="text-xs text-slate-500">{h.nat}</span>}
                    <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">ใช้บริการ {live.length} ครั้ง</span>
                  </div>
                  <div className="mt-2 divide-y divide-slate-100">
                    {rows.map((r, i) => (
                      <div key={i} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm ${r.status === "cancelled" || r.status === "moved" ? "opacity-50" : ""}`}>
                        <span className="w-24 font-medium text-slate-700">{dayTh(r.day)}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${JOB_TINT[r.src]}`}>{r.job}{r.vip ? " 👑" : ""}</span>
                        {r.office && <span className="text-xs text-slate-500">{r.office}</span>}
                        <span className="text-slate-600">{r.agent}{r.sub ? ` · ${r.sub}` : ""}</span>
                        {r.pp !== h.pp && r.pp && <span className="font-mono text-xs text-slate-400">{r.pp}</span>}
                        {r.oldPp && <span className="text-xs text-slate-400">เล่มเก่า {r.oldPp}</span>}
                        <span className="ml-auto text-right text-slate-700">
                          {r.src === "d90" ? <span className="text-slate-500">{r.until ? `ครั้งถัดไป ${dayTh(r.until)}` : "ปิดงานแล้ว"}</span> : r.collect > 0 ? <>เก็บหน้างาน <b>{money(r.collect)}</b>{r.paid > 0 && r.paid !== r.collect ? ` (รับจริง ${money(r.paid)})` : ""}{HOW[r.how] ? ` · ${HOW[r.how]}` : ""}</> : <span className="text-slate-400">ไม่เก็บหน้างาน</span>}
                          {r.status && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">{STATUS[r.status] ?? r.status}</span>}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            {groups.length === 0 && <p className="rounded-2xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-400">{asked ? "ไม่พบในประวัติ" : "ยังไม่มีประวัติในคลัง — กดปุ่ม ⬇️ ด้านบนเพื่อเก็บจากบอร์ดสัปดาห์นี้"}</p>}
          </div>
        </>
      )}
    </main>
  );
}
