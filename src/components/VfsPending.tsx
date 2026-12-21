"use client";

// ⏳ VFS: who is booked in the coming days but whose documents the VFS system has not approved yet.
// Reads GET /api/vfs/pending; `tick` changes whenever the board saves, so the list follows the ticks.
import { useEffect, useState } from "react";

type Day = { day: string; office: string; label: string; total: number; approved: number; pending: { order: number; name: string; cn: string; agent: string; sub: string }[] };
const TH_DOW = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const dayLabel = (d: string) => `${TH_DOW[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

export default function VfsPending({ tick }: { tick: number }) {
  const [days, setDays] = useState<Day[] | null>(null);
  const [today, setToday] = useState("");
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      fetch("/api/vfs/pending", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j?.days) { setDays(j.days as Day[]); setToday(j.today ?? ""); } }).catch(() => undefined);
    }, 3500);   // the board saves a moment after a tick
    return () => { alive = false; clearTimeout(t); };
  }, [tick]);
  if (!days) return null;
  const waiting = days.filter((d) => d.pending.length > 0);
  const n = waiting.reduce((s, d) => s + d.pending.length, 0), all = days.reduce((s, d) => s + d.total, 0);
  const left = (d: string) => Math.round((Date.parse(d) - Date.parse(today)) / 86400000);

  function copy() {
    const lines = waiting.flatMap((d) => [`${dayLabel(d.day)} · ${d.label}`, ...d.pending.map((p) => `  ${String(p.order).padStart(2, "0")} ${p.name}${p.cn ? ` ${p.cn}` : ""}${p.agent ? ` · ${p.agent}${p.sub ? `/${p.sub}` : ""}` : ""}`)]);
    void navigator.clipboard?.writeText([`⏳ VFS เอกสารยังไม่อนุมัติ ${n} คน`, ...lines].join("\n"));
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section className={`mb-3 rounded-xl border p-3 ${n ? "border-amber-300 bg-amber-50" : "border-emerald-200 bg-emerald-50"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className={`text-sm font-bold ${n ? "text-amber-900" : "text-emerald-800"}`}>{n ? `⏳ VFS เอกสารยังไม่อนุมัติ ${n} คน` : "✅ VFS เอกสารอนุมัติครบทุกคน"}</h2>
        <span className="text-xs text-slate-500">จากที่จองไว้ {all} คน · วันนี้ถึง 45 วันข้างหน้า · ทุกสาขา VFS</span>
        {n > 0 && <button className="ml-auto rounded-full bg-white px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-300" onClick={() => setOpen((o) => !o)}>{open ? "ซ่อน ▲" : "ดูรายชื่อ ▼"}</button>}
        {n > 0 && open && <button className="rounded-full bg-amber-400 px-3 py-1 text-xs font-semibold text-white" onClick={copy}>{copied ? "คัดลอกแล้ว ✓" : "📋 คัดลอก"}</button>}
      </div>
      {open && n > 0 && (
        <div className="mt-2 space-y-2">
          {waiting.map((d) => (
            <div key={`${d.day}|${d.office}`} className="rounded-lg bg-white/80 p-2 text-sm">
              <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-700">
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${left(d.day) <= 2 ? "bg-rose-100 text-rose-700" : left(d.day) <= 5 ? "bg-amber-200 text-amber-900" : "bg-sky-100 text-sky-800"}`}>{left(d.day) === 0 ? "วันนี้" : left(d.day) === 1 ? "พรุ่งนี้" : `อีก ${left(d.day)} วัน`}</span>
                <span>{dayLabel(d.day)} · {d.label}</span>
                <span className="text-xs font-normal text-slate-500">รอ {d.pending.length} / {d.total} คน</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-slate-700">
                {d.pending.map((p) => <span key={`${p.order}|${p.name}`}><b>{String(p.order).padStart(2, "0")}</b> {p.name || "(ยังไม่มีชื่อ)"} {p.cn} <span className="text-xs text-slate-400">{p.agent}{p.sub ? ` ↳ ${p.sub}` : ""}</span></span>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
