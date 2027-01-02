"use client";

// =============================================================
// /backup — 💾 monthly backup to keep in Google Drive
// =============================================================
// One Excel file per month: every customer of every board day, the agents' accounts (daily
// balances + every line) and the long-stay jobs. Download it on the 1st–7th for the month just
// ended and put it in Drive; the menu keeps reminding until it is done.
import { useEffect, useState } from "react";
import { buildXlsx, downloadBlob } from "@/lib/today/clientTools";

import { backupFileName, backupSheets, type MonthData } from "@/lib/backup/sheets";

type Data = MonthData & { doneAt: string; error?: string };
type Google = { configured: boolean; connected: boolean; email: string; at: string; error: string };
type St = { due: string; last: string; months: Record<string, string>; drive?: Record<string, string>; google?: Google; ready: boolean };
type Sent = { month: string; customers: number; days: number; lines: number; jobs: number; link: string; error?: string };
const DRIVE_MSG: Record<string, string> = { ok: "เชื่อม Google Drive แล้ว ✓", denied: "ยังไม่ได้อนุญาต — กดเชื่อมอีกครั้งแล้วกด “อนุญาต”", badstate: "การเชื่อมหมดเวลา — กดเชื่อมใหม่อีกครั้ง", failed: "เชื่อมไม่สำเร็จ — ตรวจว่าเพิ่ม Redirect URI ใน Google Cloud แล้ว", noconfig: "ยังไม่มีค่า AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET ในระบบ" };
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
      const blob = await buildXlsx(backupSheets(d));
      downloadBlob(blob, backupFileName(month));
      setLast({ month, customers: d.customers.length, days: d.boardDays.length, lines: d.ledgerLines.length, jobs: d.jobs.length });
      await fetch("/api/backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: month }) });
      await loadState();
      setBusy("");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(""); }
  }

  // ---- Google Drive ----
  const [driveNote, setDriveNote] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("drive");
    if (v) { setDriveNote(DRIVE_MSG[v] ?? ""); window.history.replaceState(null, "", "/backup"); }
  }, []);
  async function sendToDrive() {
    if (!month) return;
    setBusy("กำลังส่งเข้า Google Drive…"); setError(""); setSent(null);
    try {
      const r = await fetch("/api/backup/google", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }) });
      const j = (await r.json()) as Sent;
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setSent(j); await loadState();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); await loadState(); }
    setBusy("");
  }
  async function disconnect() {
    if (!window.confirm("เลิกเชื่อม Google Drive? ไฟล์ที่ส่งไปแล้วยังอยู่ใน Drive เหมือนเดิม")) return;
    await fetch("/api/backup/google", { method: "DELETE" }); setSent(null); setDriveNote(""); await loadState();
  }
  const g = st?.google;

  const done = st ? Object.entries({ ...Object.fromEntries(Object.keys(st.drive ?? {}).map((m) => [m, ""])), ...st.months }).sort(([a], [b]) => b.localeCompare(a)) : [];
  return (
    <main className="mx-auto max-w-2xl p-3 sm:p-5">
      <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">💾 สำรองข้อมูลรายเดือน</h1>
      <p className="text-sm text-slate-500">ไฟล์ Excel เดือนละ 1 ไฟล์ สำหรับเก็บใน Google Drive — ลูกค้าทุกคนของทุกวัน บัญชีเอเจนต์ และงานวีซ่ายาว</p>

      {st && !st.ready && <div className="mt-3 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-800">หน้านี้ใช้ได้เต็มที่บนระบบใหม่ (ฐานข้อมูล) เท่านั้น — บนระบบเดิมบอร์ดถูกล้างทุกสัปดาห์ ข้อมูลลูกค้าจะไม่ครบเดือน</div>}
      {st?.due && <div className="mt-3 rounded-2xl border-2 border-pink-300 bg-pink-50 px-4 py-3 text-sm font-bold text-pink-700">ถึงรอบสำรองของเดือน {label(st.due)} แล้ว — ดาวน์โหลดแล้วเก็บลง Google Drive ภายในวันที่ 7</div>}
      {st && !st.due && st.ready && <div className="mt-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700">เดือน {label(st.last)} สำรองแล้ว ✓{st.drive?.[st.last] ? " (อยู่ใน Google Drive)" : " (ดาวน์โหลดลงเครื่อง — ยังไม่ได้เข้า Drive)"} รอบถัดไปคือวันที่ 1 ของเดือนหน้า</div>}

      <section className="mt-3 rounded-2xl border-2 border-sky-100 bg-white p-4">
        <label className="text-xs font-bold text-slate-500">เดือนที่จะสำรอง
          <input id="backup-month" type="month" className="mt-1 block w-full rounded-xl border-2 border-sky-100 bg-white px-3 py-2 font-semibold text-slate-800" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <button type="button" className="mt-3 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-50" onClick={() => void download()} disabled={!!busy || !month}>{busy || `ดาวน์โหลดไฟล์สำรอง ${month ? label(month) : ""}`}</button>
        {g?.connected && <button type="button" className="ml-2 mt-3 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-50" onClick={() => void sendToDrive()} disabled={!!busy || !month}>☁️ ส่งเข้า Google Drive ตอนนี้</button>}
        {sent && <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">ส่ง {label(sent.month)} เข้า Drive แล้ว: ลูกค้า {sent.customers} คน จากบอร์ด {sent.days} วัน · รายการบัญชี {sent.lines} บรรทัด · วีซ่ายาว {sent.jobs} งาน {sent.link && <a className="font-bold underline" href={sent.link} target="_blank" rel="noreferrer">เปิดไฟล์</a>}</div>}
        {error && <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        {last && <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">ได้ไฟล์ของ {label(last.month)} แล้ว: ลูกค้า {last.customers} คน จากบอร์ด {last.days} วัน · รายการบัญชี {last.lines} บรรทัด · วีซ่ายาว {last.jobs} งาน{last.customers === 0 ? " — ไม่มีข้อมูลบอร์ดของเดือนนี้เหลืออยู่" : ""}</div>}
      </section>

      <section className="mt-3 rounded-2xl border-2 border-emerald-100 bg-white p-4 text-sm text-slate-700">
        <h2 className="font-extrabold text-slate-900">☁️ ส่งเข้า Google Drive อัตโนมัติ</h2>
        {driveNote && <div className="mt-2 rounded-xl bg-sky-50 px-3 py-2 font-semibold text-sky-800">{driveNote}</div>}
        {g?.connected ? (
          <>
            <p className="mt-2">เชื่อมแล้วกับ <b>{g.email || "บัญชี Google"}</b> — ทุกคืนวันที่ 1 ระบบส่งไฟล์ของเดือนที่แล้วเข้า Drive เอง และส่งทับอีกครั้งคืนวันที่ 7 เผื่อมีแก้ย้อนหลัง</p>
            {g.error && <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-700">{g.error}</div>}
            <button type="button" className="mt-2 text-xs font-bold text-slate-400 underline" onClick={() => void disconnect()}>เลิกเชื่อม</button>
          </>
        ) : (
          <>
            <p className="mt-2">เชื่อมบัญชี Google ครั้งเดียว แล้วระบบจะส่งไฟล์สำรองเข้า Drive เองทุกต้นเดือน — ระบบเห็นเฉพาะโฟลเดอร์และไฟล์ที่ระบบสร้างเอง ไม่เห็นไฟล์อื่นใน Drive</p>
            <a href="/api/backup/google" className="mt-2 inline-block rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-white">เชื่อม Google Drive</a>
          </>
        )}
        <pre className="mt-3 overflow-x-auto rounded-xl bg-amber-50 p-3 text-[13px] leading-6 text-slate-800">{`TM7 สำรองข้อมูล/
  ${month ? month.slice(0, 4) : "2026"}/
    ${month || "2026-11"} TM7 สำรองข้อมูล.xlsx`}</pre>
        <p className="mt-2 text-slate-500">ส่งซ้ำได้ ไฟล์เดือนเดียวกันจะถูกแทนที่ ไม่ซ้อนกัน · ปุ่มดาวน์โหลดด้านบนยังใช้ได้ตามเดิม (ไฟล์ลงเครื่อง ไม่ได้เข้า Drive)</p>
      </section>

      {done.length > 0 && (
        <section className="mt-3 rounded-2xl border-2 border-slate-100 bg-white p-4 text-sm">
          <h2 className="font-extrabold text-slate-900">เดือนที่สำรองแล้ว</h2>
          <ul className="mt-1">{done.map(([m, at]) => <li key={m} className="flex justify-between border-t border-slate-100 py-1.5 first:border-t-0"><span className="font-semibold">{label(m)}</span><span className="text-right text-slate-500">{at ? `ดาวน์โหลดเมื่อ ${when(at)}` : "ยังไม่ได้ดาวน์โหลดลงเครื่อง"}{st?.drive?.[m] ? <><br /><span className="text-emerald-600">☁️ เข้า Drive เมื่อ {when(st.drive[m])}</span></> : null}</span></li>)}</ul>
        </section>
      )}
      <p className="mt-3 text-xs text-slate-400">ข้อมูลบอร์ดเก็บในระบบ 45 วัน จึงควรสำรองของเดือนที่แล้วภายในวันที่ 7 · รูปพาสปอร์ตและไฟล์ลูกค้าไม่อยู่ในไฟล์นี้</p>
    </main>
  );
}
