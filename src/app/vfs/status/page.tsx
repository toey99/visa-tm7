"use client";

// /vfs/status — 📋 สถานะเอกสาร VFS: a picture to send an agency, showing for a chosen range of days which of its
// VFS customers have had their documents approved by the VFS system and which are still waiting.
// Reads GET /api/vfs/pending?from&to (the tick "เอกสารอนุมัติแล้ว" on the VFS board). Never shows money.
// Agent-facing: Thai + Chinese, no company branding.

import { useEffect, useMemo, useRef, useState } from "react";
import { FestiveStrip } from "@/components/Festive";
import { captureNode, chatJpeg, downloadBlob } from "@/lib/today/clientTools";

type Person = { order: number; an: number; name: string; cn: string; agent: string; sub: string; ok: boolean };
type Day = { day: string; office: string; label: string; people: Person[] };
type Show = "all" | "wait" | "ok";

const FONT = "system-ui, 'Noto Sans Thai', 'Noto Sans SC', 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
const WD_TH = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const WD_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const MON_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const wd = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const dayTh = (d: string) => `${WD_TH[wd(d)]} ${Number(d.slice(8, 10))} ${MON_TH[Number(d.slice(5, 7)) - 1]}`;
const dayZh = (d: string) => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日 ${WD_ZH[wd(d)]}`;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const bkkToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const no = (n: number) => String(n).padStart(2, "0");
const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-xs font-semibold ${on ? "bg-sky-500 text-white" : "border border-slate-300 bg-white text-slate-700"}`;
const DIRECT = "ลูกค้าตรง";

export default function VfsStatusPage() {
  const [from, setFrom] = useState(bkkToday);
  const [to, setTo] = useState(() => addDays(bkkToday(), 14));
  const [days, setDays] = useState<Day[] | null>(null);
  const [error, setError] = useState("");
  const [agent, setAgent] = useState("");            // "" = every agency
  const [show, setShow] = useState<Show>("all");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!from || !to || from > to) return;
    let alive = true;
    setDays(null); setError("");
    fetch(`/api/vfs/pending?from=${from}&to=${to}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || "โหลดไม่สำเร็จ"); if (alive) setDays(j.days as Day[]); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [from, to]);

  const agents = useMemo(() => Array.from(new Set((days ?? []).flatMap((d) => d.people.map((p) => p.agent || DIRECT)))).sort(), [days]);
  const blocks = useMemo(() => (days ?? []).map((d) => ({ ...d, people: d.people.filter((p) => (!agent || (p.agent || DIRECT) === agent) && (show === "all" || (show === "ok") === p.ok)) })).filter((d) => d.people.length > 0), [days, agent, show]);
  // the counters always describe the agency's whole range, whatever the status filter shows
  const mine = useMemo(() => (days ?? []).flatMap((d) => d.people.filter((p) => !agent || (p.agent || DIRECT) === agent)), [days, agent]);
  const okN = mine.filter((p) => p.ok).length, waitN = mine.length - okN;
  const shown = blocks.reduce((s, d) => s + d.people.length, 0);
  const fileBase = `vfs_status_${from}_${to}${agent ? `_${agent}` : ""}`;

  async function picture(share: boolean) {
    if (!ref.current || !shown) return;
    setBusy(true); setMsg("");
    try {
      const png = await captureNode(ref.current);
      if (!png) throw new Error("ทำรูปไม่สำเร็จ ลองอีกครั้ง");
      const b = await chatJpeg(png).catch(() => png);
      const file = new File([b], `${fileBase}.jpg`, { type: b.type || "image/jpeg" });
      if (share && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else downloadBlob(b, `${fileBase}.jpg`);
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  function copyText() {
    const lines = blocks.flatMap((d) => [`📅 ${dayZh(d.day)} · ${d.label}`, ...d.people.map((p) => `${p.ok ? "✅ 已批准" : "⏳ 待审批"}  ${no(agent ? p.an : p.order)} ${p.name}${p.cn ? ` ${p.cn}` : ""}`)]);
    void navigator.clipboard?.writeText([`VFS 资料审核状态 ${dm(from)} – ${dm(to)}${agent ? ` · ${agent}` : ""}`, `✅ 已批准 ${okN} 人 · ⏳ 待审批 ${waitN} 人`, ...lines].join("\n"));
    setMsg("คัดลอกข้อความแล้ว");
  }

  const cols = `52px 1fr ${agent ? "" : "120px "}190px`;
  const th: React.CSSProperties = { padding: "6px 8px", fontSize: 12, fontWeight: 700, color: "#475569", textAlign: "center", lineHeight: 1.25 };

  return (
    <main className="mx-auto max-w-4xl px-3 pb-16 pt-4">
      <h1 className="text-xl font-bold text-slate-800">📋 สถานะเอกสาร VFS</h1>
      <p className="mt-1 text-xs text-slate-500">ใบสรุปส่งเอเจนซี่: ลูกค้า VFS ในช่วงวันที่เลือก ใครเอกสารอนุมัติแล้ว ใครยังรอ — สถานะมาจากปุ่มติ๊ก "เอกสารอนุมัติแล้ว" บนการ์ดในบอร์ด VFS</p>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1">ตั้งแต่ <input type="date" className="rounded-lg border border-slate-300 px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-1">ถึง <input type="date" className="rounded-lg border border-slate-300 px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {([[7, "7 วัน"], [14, "14 วัน"], [30, "30 วัน"]] as [number, string][]).map(([n, t]) => <button key={n} className={chip(from === bkkToday() && to === addDays(bkkToday(), n))} onClick={() => { setFrom(bkkToday()); setTo(addDays(bkkToday(), n)); }}>{t}</button>)}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-xs text-slate-500">เอเจนซี่:</span>
        <button className={chip(agent === "")} onClick={() => setAgent("")}>ทุกเอเจนซี่</button>
        {agents.map((a) => <button key={a} className={chip(agent === a)} onClick={() => setAgent(a)}>{a}</button>)}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-xs text-slate-500">แสดง:</span>
        {([["all", "ทั้งหมด"], ["wait", "⏳ เฉพาะรออนุมัติ"], ["ok", "✅ เฉพาะอนุมัติแล้ว"]] as [Show, string][]).map(([k, t]) => <button key={k} className={chip(show === k)} onClick={() => setShow(k)}>{t}</button>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="rounded-full bg-emerald-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" disabled={busy || !shown} onClick={() => void picture(true)}>📤 ส่งรูป</button>
        <button className="rounded-full bg-sky-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" disabled={busy || !shown} onClick={() => void picture(false)}>⬇️ โหลดรูป</button>
        <button className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-40" disabled={!shown} onClick={copyText}>📋 คัดลอกข้อความ (จีน)</button>
        {busy && <span className="text-xs text-slate-400">กำลังทำรูป…</span>}
        {msg && <span className="text-xs text-slate-500">{msg}</span>}
      </div>
      {from > to && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">วันเริ่มต้นอยู่หลังวันสิ้นสุด</p>}
      {error && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {!days && !error && from <= to && <p className="mt-3 text-sm text-slate-400">กำลังโหลด…</p>}
      {days && !shown && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-400">ไม่มีลูกค้า VFS ตามเงื่อนไขนี้</p>}

      {days && shown > 0 && (
        <div className="mt-4 overflow-x-auto">
          <div ref={ref} style={{ width: 760, padding: 22, background: "linear-gradient(135deg,#e0f2fe,#f0fdf4 55%,#fef9c3)", fontFamily: FONT, boxSizing: "border-box", color: "#0f172a" }}>
            <FestiveStrip />
            <div style={{ background: "#38bdf8", color: "#fff", borderRadius: 18, padding: "14px 20px" }}>
              <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.2 }}>VFS 资料审核状态</div>
              <div style={{ fontSize: 17, fontWeight: 700, opacity: 0.95 }}>สถานะเอกสาร VFS{agent ? ` · ${agent}` : ""}</div>
              <div style={{ fontSize: 14, marginTop: 2, opacity: 0.95 }}>{dm(from)} – {dm(to)}</div>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
              <div style={{ flex: 1, background: "#dcfce7", borderRadius: 14, padding: "8px 14px" }}><div style={{ fontSize: 13, color: "#166534", fontWeight: 700 }}>✅ 已批准 · อนุมัติแล้ว</div><div style={{ fontSize: 26, fontWeight: 800, color: "#166534" }}>{okN} <span style={{ fontSize: 14 }}>人 / คน</span></div></div>
              <div style={{ flex: 1, background: "#fef3c7", borderRadius: 14, padding: "8px 14px" }}><div style={{ fontSize: 13, color: "#92400e", fontWeight: 700 }}>⏳ 待审批 · รออนุมัติ</div><div style={{ fontSize: 26, fontWeight: 800, color: "#92400e" }}>{waitN} <span style={{ fontSize: 14 }}>人 / คน</span></div></div>
            </div>
            {blocks.map((d) => (
              <div key={`${d.day}|${d.office}`} style={{ marginTop: 12, background: "#fff", borderRadius: 14, padding: "10px 12px" }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 19, fontWeight: 800, color: "#0369a1" }}>📅 {dayZh(d.day)}</span>
                  <span style={{ fontSize: 14, color: "#475569" }}>{dayTh(d.day)} · {d.label}</span>
                  <span style={{ marginLeft: "auto", background: "#e0f2fe", color: "#075985", borderRadius: 999, padding: "2px 12px", fontSize: 13, fontWeight: 800 }}>{d.people.length} 人 · คน</span>
                </div>
                <div style={{ marginTop: 8, borderRadius: 10, overflow: "hidden", border: "1px solid #e2e8f0" }}>
                  <div style={{ display: "grid", gridTemplateColumns: cols, background: "#f8fafc" }}>
                    <div style={th}>No.</div><div style={{ ...th, textAlign: "left" }}>客户 · ชื่อลูกค้า</div>{!agent && <div style={th}>代理 · เอเจนซี่</div>}<div style={th}>资料状态 · สถานะเอกสาร</div>
                  </div>
                  {d.people.map((p) => (
                    <div key={`${p.order}|${p.name}`} style={{ display: "grid", gridTemplateColumns: cols, alignItems: "center", borderTop: "1px solid #eef2f7", background: p.ok ? "#fff" : "#fffbeb" }}>
                      <div style={{ padding: "7px 8px", textAlign: "center", fontSize: 16, fontWeight: 800, color: "#334155" }}>{no(agent ? p.an : p.order)}</div>
                      <div style={{ padding: "7px 8px" }}>
                        <span style={{ fontSize: 14, fontWeight: 700 }}>{p.name || "—"}</span>{p.cn && <span style={{ fontSize: 16, marginLeft: 8 }}>{p.cn}</span>}
                        {agent && p.sub && <span style={{ fontSize: 12, color: "#64748b", marginLeft: 8 }}>↳ {p.sub}</span>}
                      </div>
                      {!agent && <div style={{ padding: "7px 8px", textAlign: "center", fontSize: 12, color: "#475569" }}>{p.agent || DIRECT}{p.sub ? ` ↳ ${p.sub}` : ""}</div>}
                      <div style={{ padding: "7px 8px", textAlign: "center" }}>
                        <span style={{ display: "inline-block", borderRadius: 999, padding: "3px 12px", fontSize: 13, fontWeight: 800, background: p.ok ? "#bbf7d0" : "#fde68a", color: p.ok ? "#166534" : "#92400e" }}>{p.ok ? "✅ 已批准 · อนุมัติแล้ว" : "⏳ 待审批 · รออนุมัติ"}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div style={{ marginTop: 10, fontSize: 12, color: "#64748b", textAlign: "center" }}>{agent ? "No. = 当日名单上的编号 · เลขตามรูป summary ของวันนั้น" : "No. = เลขการ์ดในบอร์ดของวันนั้น"} · 更新 {dm(bkkToday())}</div>
          </div>
        </div>
      )}
    </main>
  );
}
