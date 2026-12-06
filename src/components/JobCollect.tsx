"use client";

// =============================================================
// JobCollect — "ค่าบริการที่ต้องชำระ" card for a long-stay job (/jobs)
// =============================================================
// Same picture the day boards make (CollectCard), built from a job line:
// name, passport, job type and the amount to collect on site. A job keeps no
// photo, so one can be attached here just for the picture (never uploaded).

import { useEffect, useMemo, useRef, useState } from "react";
import CollectCard from "@/components/CollectCard";
import { jobPhotoUrl, type Job } from "@/lib/jobs/store";
import type { DayMeta, Person } from "@/lib/today/types";
import { isOfficeId } from "@/lib/offices";
import { captureNode, chatJpeg, downloadBlob } from "@/lib/today/clientTools";

const bkk = (plus = 0) => new Date(Date.now() + 7 * 3600 * 1000 + plus * 86400000).toISOString().slice(0, 10);
// long-stay look: pastel lime, not used by any office board
const JOB_COLORS = { accent: "#65a30d", bg: "linear-gradient(135deg,#ecfccb,#fbfff0 40%,#d9f99d)" };
const inp = "w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";

export default function JobCollect({ job, onClose }: { job: Job; onClose: () => void }) {
  const [amount, setAmount] = useState(job.collect || job.sale || 0);
  // collecting is usually tomorrow at the office; a job already dated ahead keeps its day
  const [day, setDay] = useState(job.day > bkk() ? job.day : bkk(1));
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  // the photo kept with the job (if any) is the default face on the card
  useEffect(() => {
    const u = jobPhotoUrl(job); if (!u) return;
    let off = false;
    fetch(u).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b && !off) setPhoto((p) => p ?? b); }).catch(() => {});
    return () => { off = true; };
  }, [job]);

  const person = useMemo(() => ({
    id: job.id || "job", order: 0, files: [], photo: photo ?? undefined,
    fields: { lastName: job.customer, firstName: "", chineseName: job.cn ?? "", passportNo: job.passportNo ?? "", nationality: job.nationality ?? "", amount: String(amount || 0), note },
  }) as unknown as Person, [job, amount, note, photo]);
  const meta = useMemo(() => ({
    date: `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`, office: isOfficeId(job.office ?? "") ? job.office : "BANGKOK", jobType: job.type, formLocation: "",
  }) as unknown as DayMeta, [day, job]);

  async function make(): Promise<Blob | null> {
    if (!amount) { setError("ยังไม่ใส่ยอดเงิน"); return null; }
    if (!ref.current) return null;
    setBusy(true); setError("");
    try { const png = await captureNode(ref.current); return png ? await chatJpeg(png).catch(() => png) : null; }   // JPEG: small enough for chat apps
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return null; }
    finally { setBusy(false); }
  }
  const fileName = `เก็บ-${amount}-${job.customer.replace(/[\\/:*?"<>|]/g, " ").trim()}.jpg`;
  async function download() { const b = await make(); if (b) downloadBlob(b, fileName); }
  async function share() {
    const b = await make(); if (!b) return;
    const file = new File([b], fileName, { type: b.type || "image/jpeg" });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else downloadBlob(b, fileName);
    } catch { /* share sheet closed */ }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-900/40 p-3" onClick={onClose}>
      <div className="w-full max-w-[420px] rounded-2xl bg-white p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-amber-700">💰 ใบเก็บเงิน — {job.customer}</h2>
          <button className="rounded-lg px-2 text-slate-400" onClick={onClose}>✕</button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-slate-600">ยอดที่เก็บ (บาท)<input className={inp} type="number" inputMode="numeric" value={amount || ""} onChange={(e) => setAmount(Number(e.target.value) || 0)} /></label>
          <label className="block text-xs text-slate-600">วันที่เก็บ<input className={inp} type="date" value={day} onChange={(e) => setDay(e.target.value || bkk(1))} /></label>
          <label className="col-span-2 block text-xs text-slate-600">หมายเหตุบนรูป (ไม่ใส่ก็ได้)<input className={inp} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น มัดจำแล้ว 5,000 · 已付定金" /></label>
          <label className="col-span-2 block text-xs text-slate-600">{job.photoAt ? "เปลี่ยนรูปลูกค้าเฉพาะใบนี้ (ปกติใช้รูปที่เก็บกับงาน)" : "รูปลูกค้า (ใส่เฉพาะใบนี้ — จะเก็บถาวรให้กด แก้ ที่งาน)"}
            <input className="mt-1 block w-full text-xs" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </label>
        </div>

        {/* live preview: the real 720 px card, scaled down to fit the panel */}
        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200" style={{ height: 720 * 0.55 * 0.72 + 8 }}>
          <div style={{ width: 720, transform: "scale(0.55)", transformOrigin: "top left" }}>
            <CollectCard person={person} meta={meta} label="🗂 LONG STAY VISA" service={job.type} hideOrder colors={JOB_COLORS} />
          </div>
        </div>
        {/* the copy that is captured (off-screen, full size) */}
        <div style={{ position: "fixed", left: -10000, top: 0 }}>
          <CollectCard ref={ref} person={person} meta={meta} label="🗂 LONG STAY VISA" service={job.type} hideOrder colors={JOB_COLORS} />
        </div>

        {error && <div className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700">{error}</div>}
        <div className="mt-3 flex gap-2">
          <button disabled={busy} className="flex-1 rounded-xl bg-amber-400 px-3 py-2 text-sm font-semibold text-amber-950 disabled:opacity-50" onClick={() => void share()}>{busy ? "กำลังทำรูป…" : "📤 ส่งรูป"}</button>
          <button disabled={busy} className="flex-1 rounded-xl bg-sky-100 px-3 py-2 text-sm font-semibold text-sky-800 disabled:opacity-50" onClick={() => void download()}>⬇️ ดาวน์โหลด</button>
        </div>
      </div>
    </div>
  );
}
