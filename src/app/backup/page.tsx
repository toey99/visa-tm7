"use client";

// =============================================================
// /backup — 💾 monthly backup to keep in Google Drive
// =============================================================
// One Excel file per month: every customer of every board day, the agents' accounts (daily
// balances + every line) and the long-stay jobs. Download it on the 1st–7th for the month just
// ended and put it in Drive; the menu keeps reminding until it is done.
import { useEffect, useState } from "react";
import { buildXlsx, downloadBlob } from "@/lib/today/clientTools";

type Cell = string | number | null;
type Data = { month: string; customers: Cell[][]; boardDays: string[]; ledgerDays: Cell[][]; ledgerLines: Cell[][]; jobs: Cell[][]; doneAt: string; error?: string };
type St = { due: string; last: string; months: Record<string, string>; ready: boolean };
const TH_MONTH = ["", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const label = (m: string) => `${TH_MONTH[+m.slice(5, 7)]} ${m.slice(0, 4)}`;
const when = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });

export default function BackupPage() {
  const [st, setSt] = useState<St | null>(null);
  const [month, setMonth] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [last, setLast] = useState<{ month: string; customers: number; days: number; lines: number; jobs: number } | null>(null);

  async function loadState() {
    try { const j = (await (await fetch("/api/backup?state=1", { cache: "no-store" })).json()) as St; setSt(j); setMonth((m) => m || j.last); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }
  useEffect(() => { void loadState(); }, []);

  async function download() {
    if (!month) return;
    setBusy("กำลังรวบรวมข้อมูล…"); setError("");
    try {
      const r = await fetch(`/api/backup?month=${month}`, { cache: "no-store" });
      const d = (await r.json()) as Data;
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setBusy("กำลังสร้างไฟล์ Excel…");
      const blob = await buildXlsx([
        { name: "ลูกค้า", widths: [11, 9, 22, 5, 26, 10, 12, 12, 11, 10, 14, 10, 9, 11, 9, 9, 18, 11, 11, 20, 13, 30],
          rows: [["วันที่", "บอร์ด", "สำนักงาน", "ลำดับ", "ชื่อ (นามสกุลก่อน)", "ชื่อจีน", "สัญชาติ", "พาสปอร์ต", "วันเกิด", "เอเจนต์", "เอเจนต์ย่อย", "สถานะ", "ยอดเก็บ", "จ่ายแบบ", "รับจริง", "ฝากเก็บเพิ่ม", "โน้ตฝากเก็บ", "อนุญาตถึง", "วันหมดอายุใหม่", "หมายเหตุพิเศษ", "โทร", "โน้ต"], ...d.customers] },
        { name: "บัญชีรายวัน", widths: [11, 10, 12, 12, 12, 12, 13, 10, 40],
          rows: [["วันที่", "เอเจนต์", "ยกมา", "ค่างาน", "เงินเข้า", "ปรับยอด", "ยกไป", "สถานะ", "หมายเหตุ"], ...d.ledgerDays] },
        { name: "รายการบัญชี", widths: [11, 10, 14, 28, 10, 12, 44, 12],
          rows: [["วันที่", "เอเจนต์", "ประเภท", "รายการ / ชื่อ", "ชื่อจีน", "พาสปอร์ต", "รายละเอียด", "จำนวนเงิน (+เข้า / −ค่างาน)"], ...d.ledgerLines] },
        { name: "วีซ่ายาว", widths: [11, 16, 26, 10, 12, 12, 10, 14, 10, 10, 26, 10, 11, 30],
          rows: [["วันที่", "ประเภท", "ลูกค้า", "ชื่อจีน", "พาสปอร์ต", "สัญชาติ", "เอเจนต์", "สำนักงาน", "ราคาขาย", "ต้นทุน", "โน้ตต้นทุน", "สถานะ", "นัดรับ", "โน้ต"], ...d.jobs] },
      ]);
      downloadBlob(blob, `${month} TM7 สำรองข้อมูล.xlsx`);
      setLast({ month, customers: d.customers.length, days: d.boardDays.length, lines: d.ledgerLines.length, jobs: d.jobs.length });
      await fetch("/api/backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: month }) });
      await loadState();
      setBusy("");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(""); }
  }

  const done = st ? Object.entries(st.months).sort(([a], [b]) => b.localeCompare(a)) : [];
  return (
    <main className="mx-auto max-w-2xl p-3 sm:p-5">
      <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">💾 สำรองข้อมูลรายเดือน</h1>
      <p className="text-sm text-slate-500">ไฟล์ Excel เดือนละ 1 ไฟล์ สำหรับเก็บใน Google Drive — ลูกค้าทุกคนของทุกวัน บัญชีเอเจนต์ และงานวีซ่ายาว</p>

      {st && !st.ready && <div className="mt-3 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-800">หน้านี้ใช้ได้เต็มที่บนระบบใหม่ (ฐานข้อมูล) เท่านั้น — บนระบบเดิมบอร์ดถูกล้างทุกสัปดาห์ ข้อมูลลูกค้าจะไม่ครบเดือน</div>}
      {st?.due && <div className="mt-3 rounded-2xl border-2 border-pink-300 bg-pink-50 px-4 py-3 text-sm font-bold text-pink-700">ถึงรอบสำรองของเดือน {label(st.due)} แล้ว — ดาวน์โหลดแล้วเก็บลง Google Drive ภายในวันที่ 7</div>}
      {st && !st.due && st.ready && <div className="mt-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700">เดือน {label(st.last)} สำรองแล้ว ✓ รอบถัดไปคือวันที่ 1 ของเดือนหน้า</div>}

      <section className="mt-3 rounded-2xl border-2 border-sky-100 bg-white p-4">
        <label className="text-xs font-bold text-slate-500">เดือนที่จะสำรอง
          <input id="backup-month" type="month" className="mt-1 block w-full rounded-xl border-2 border-sky-100 bg-white px-3 py-2 font-semibold text-slate-800" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <button type="button" className="mt-3 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-50" onClick={() => void download()} disabled={!!busy || !month}>{busy || `ดาวน์โหลดไฟล์สำรอง ${month ? label(month) : ""}`}</button>
        {error && <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        {last && <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">ได้ไฟล์ของ {label(last.month)} แล้ว: ลูกค้า {last.customers} คน จากบอร์ด {last.days} วัน · รายการบัญชี {last.lines} บรรทัด · วีซ่ายาว {last.jobs} งาน{last.customers === 0 ? " — ไม่มีข้อมูลบอร์ดของเดือนนี้เหลืออยู่" : ""}</div>}
      </section>

      <section className="mt-3 rounded-2xl border-2 border-amber-100 bg-white p-4 text-sm text-slate-700">
        <h2 className="font-extrabold text-slate-900">เก็บใน Google Drive ที่ไหน</h2>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-amber-50 p-3 text-[13px] leading-6 text-slate-800">{`TM7 สำรองข้อมูล/
  ${month ? month.slice(0, 4) : "2026"}/
    ${month || "2026-11"} TM7 สำรองข้อมูล.xlsx`}</pre>
        <p className="mt-2 text-slate-500">ชื่อไฟล์ขึ้นต้นด้วยปี-เดือน จึงเรียงตามเวลาเองในโฟลเดอร์ ดาวน์โหลดซ้ำได้ ไฟล์ใหม่ใช้ทับของเดิมได้เลย</p>
      </section>

      {done.length > 0 && (
        <section className="mt-3 rounded-2xl border-2 border-slate-100 bg-white p-4 text-sm">
          <h2 className="font-extrabold text-slate-900">เดือนที่สำรองแล้ว</h2>
          <ul className="mt-1">{done.map(([m, at]) => <li key={m} className="flex justify-between border-t border-slate-100 py-1.5 first:border-t-0"><span className="font-semibold">{label(m)}</span><span className="text-slate-500">ดาวน์โหลดเมื่อ {when(at)}</span></li>)}</ul>
        </section>
      )}
      <p className="mt-3 text-xs text-slate-400">ข้อมูลบอร์ดเก็บในระบบ 45 วัน จึงควรสำรองของเดือนที่แล้วภายในวันที่ 7 · รูปพาสปอร์ตและไฟล์ลูกค้าไม่อยู่ในไฟล์นี้</p>
    </main>
  );
}
