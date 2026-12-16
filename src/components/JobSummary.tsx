"use client";

// =============================================================
// JobSummary — one-picture summary of long-stay jobs for an agency
// =============================================================
// The /jobs counterpart of the day board's Summary: pick the agency and
// which cases (one day / the month / still waiting), get a PNG listing each
// customer (surname first as keyed, 中文, passport, job type, status,
// result date, price). Jobs keep no photo, so it is a list, not a face grid.

import { useMemo, useRef, useState } from "react";
import { jobPhotoUrl, type Job } from "@/lib/jobs/store";
import { captureNode, chatJpeg, downloadBlob } from "@/lib/today/clientTools";

import { FestiveStrip } from "@/components/Festive";
const FONT = "system-ui, 'Noto Sans Thai', 'Noto Sans SC', 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
const MONO = "'Courier New', ui-monospace, monospace";
// pastel lime — no office board or agent sheet uses it
const ACCENT = "#65a30d";
const HEAD = "linear-gradient(120deg,#a3e635,#bef264 60%,#d9f99d)";
const INK = "#1a2e05";
const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const dTh = (d: string) => (d ? `${Number(d.slice(8, 10))} ${TH_MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(0, 4)) + 543}` : "");
const dm = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "");
const money = (n: number) => Math.round(n).toLocaleString("en-US");
const STATUS: Record<string, { zh: string; bg: string; fg: string; icon: string }> = {
  "ยื่นแล้ว": { zh: "已递交", bg: "#e0f2fe", fg: "#075985", icon: "📨" },
  "รอพิจารณา": { zh: "审核中", bg: "#fef3c7", fg: "#92400e", icon: "⏳" },
  "รับเล่มแล้ว": { zh: "已取件", bg: "#dcfce7", fg: "#166534", icon: "✅" },
  "ไม่ผ่าน": { zh: "未通过", bg: "#ffe4e6", fg: "#9f1239", icon: "⛔" },
};
type Scope = "day" | "month" | "pending";
const chip = (on: boolean) => `rounded-full px-3 py-0.5 text-xs ${on ? "bg-lime-500 text-white" : "border border-slate-300 bg-white text-slate-700"}`;

export default function JobSummary({ jobs, month, onClose }: { jobs: Job[]; month: string; onClose: () => void }) {
  const live = useMemo(() => jobs.filter((j) => j.status !== "ยกเลิก"), [jobs]);
  const agents = useMemo(() => Array.from(new Set(live.map((j) => j.agent).filter(Boolean))), [live]);
  const [agent, setAgent] = useState(agents[0] ?? "");
  const mine = useMemo(() => live.filter((j) => j.agent === agent), [live, agent]);
  const days = useMemo(() => Array.from(new Set(mine.map((j) => j.day))).sort().reverse(), [mine]);
  const [scope, setScope] = useState<Scope>("day");
  const [dayPick, setDayPick] = useState("");
  const day = days.includes(dayPick) ? dayPick : days[0] ?? "";
  const [showPrice, setShowPrice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  const list = useMemo(() => {
    const l = scope === "day" ? mine.filter((j) => j.day === day) : scope === "pending" ? mine.filter((j) => j.status === "ยื่นแล้ว" || j.status === "รอพิจารณา") : mine;
    return [...l].sort((a, b) => a.day.localeCompare(b.day) || a.customer.localeCompare(b.customer));
  }, [mine, scope, day]);
  const total = list.reduce((s, j) => s + (j.sale || 0), 0);
  const cash = list.filter((j) => (j.collect ?? 0) > 0);
  const cashSum = cash.reduce((s, j) => s + (j.collect ?? 0), 0);
  const got = cash.filter((j) => j.collected);
  const gotSum = got.reduce((s, j) => s + (j.collect ?? 0), 0);
  const unpaid = list.filter((j) => (j.paid ?? "pending") === "pending" && !(j.collect ?? 0));
  const unpaidSum = unpaid.reduce((s, j) => s + (j.sale || 0), 0);
  const [yy, mm] = month.split("-");
  const when = scope === "day" ? dTh(day) : `${TH_MONTHS[Number(mm) - 1]} ${Number(yy) + 543}`;
  const whenZh = scope === "day" && day ? `${day.slice(0, 4)}年${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日` : `${yy}年${Number(mm)}月`;
  const scopeLabel = scope === "day" ? "งานที่ยื่น · 递交日" : scope === "pending" ? "งานที่รอผล · 待出结果" : "งานทั้งเดือน · 本月全部";

  async function make(): Promise<Blob | null> {
    if (!list.length) { setError("ไม่มีงานตามที่เลือก"); return null; }
    if (!ref.current) return null;
    setBusy(true); setError("");
    try { const png = await captureNode(ref.current); return png ? await chatJpeg(png).catch(() => png) : null; }   // JPEG: small enough for chat apps
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return null; }
    finally { setBusy(false); }
  }
  const fileName = `summary_longstay_${agent}_${scope === "day" ? day : month}${scope === "pending" ? "_pending" : ""}.jpg`;
  async function download() { const b = await make(); if (b) downloadBlob(b, fileName); }
  async function share() {
    const b = await make(); if (!b) return;
    const file = new File([b], fileName, { type: b.type || "image/jpeg" });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else downloadBlob(b, fileName);
    } catch { /* share sheet closed */ }
  }

  const sheet = (
    <div style={{ width: 900, padding: 20, background: "linear-gradient(135deg,#f7fee7 0%,#ecfccb 55%,#fef9c3 100%)", fontFamily: FONT, position: "relative", overflow: "hidden", boxSizing: "border-box" }}>
      <div style={{ position: "absolute", right: -80, top: -80, width: 260, height: 260, borderRadius: "50%", background: ACCENT, opacity: 0.07 }} />
      <FestiveStrip />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: HEAD, color: INK, borderRadius: 16, padding: "14px 20px", boxShadow: "0 4px 14px rgba(0,0,0,.12)", position: "relative" }}>
        <div>
          <div style={{ fontSize: 24, fontWeight: 800, lineHeight: 1.1 }}>🗂 LONG STAY VISA<span style={{ marginLeft: 10, fontSize: 15, fontWeight: 700, background: "rgba(255,255,255,.6)", borderRadius: 999, padding: "3px 12px", verticalAlign: "middle" }}>🏢 {agent}</span></div>
          <div style={{ fontSize: 13, opacity: 0.92, marginTop: 4 }}>วีซ่าระยะยาว · 长期签证 · {scopeLabel}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.2 }}>{when}</div>
          <div style={{ fontSize: 12, opacity: 0.95 }}>{whenZh}</div>
        </div>
      </div>

      <div style={{ background: "rgba(255,255,255,.95)", borderRadius: 16, padding: "8px 18px", marginTop: 12, boxShadow: "0 2px 10px rgba(0,0,0,.05)", position: "relative" }}>
        {list.map((j, i) => {
          const st = STATUS[j.status] ?? STATUS["ยื่นแล้ว"];
          const paid = j.paid ?? "pending";
          return (
            <div key={j.id} style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 0", borderTop: i ? "1px dashed #d9f99d" : "none" }}>
              <div style={{ flex: "0 0 84px", position: "relative" }}>
                {jobPhotoUrl(j)
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={jobPhotoUrl(j)} alt="" style={{ width: 84, height: 109, objectFit: "cover", borderRadius: 10, boxShadow: "0 2px 6px rgba(0,0,0,.2)", display: "block" }} />
                  : <div style={{ width: 84, height: 109, borderRadius: 10, background: "#f1f5f9", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34 }}>👤</div>}
                <span style={{ position: "absolute", top: -7, left: -7, width: 28, height: 28, borderRadius: "50%", background: "#a3e635", color: INK, fontSize: 14, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", boxShadow: "0 1px 4px rgba(0,0,0,.25)" }}>{i + 1}</span>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ fontFamily: MONO, fontSize: 21, fontWeight: 700, color: "#111", wordBreak: "break-word" }}>{j.customer}</span>
                  {j.cn && <span style={{ fontSize: 24, color: "#111" }}>{j.cn}</span>}
                </div>
                <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                  <span style={{ background: "#ede9fe", color: "#5b21b6", borderRadius: 8, padding: "3px 9px", fontSize: 13, fontWeight: 700 }}>📋 {j.type}</span>
                  {j.passportNo && <span style={{ fontFamily: MONO, background: "#f1f5f9", color: "#0f172a", borderRadius: 8, padding: "3px 9px", fontSize: 13, fontWeight: 700 }}>🛂 {j.passportNo}</span>}
                  {j.nationality && <span style={{ background: "#f1f5f9", color: "#334155", borderRadius: 8, padding: "3px 9px", fontSize: 12, fontWeight: 700 }}>{j.nationality}</span>}
                  {scope !== "day" && <span style={{ fontSize: 12, color: "#64748b" }}>ยื่น {dm(j.day)}</span>}
                </div>
                {j.note && <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>📝 {j.note}</div>}
              </div>
              <div style={{ flex: "0 0 auto", textAlign: "right" }}>
                <div style={{ display: "inline-block", background: st.bg, color: st.fg, borderRadius: 8, padding: "4px 10px", fontSize: 13, fontWeight: 800 }}>{st.icon} {j.status} · {st.zh}</div>
                {j.dueDay && <div style={{ fontSize: 12, color: "#475569", marginTop: 4, fontWeight: 700 }}>📅 นัดรับ · 取件 {dm(j.dueDay)}</div>}
                {/* cash to take from the customer on site — always shown, it is the instruction for the day */}
                {(j.collect ?? 0) > 0 && (
                  <div style={{ marginTop: 5 }}>
                    {j.collected
                      ? <span style={{ display: "inline-block", background: "#dcfce7", color: "#166534", borderRadius: 8, padding: "5px 12px", fontSize: 16, fontWeight: 900, border: "2px solid #4ade80" }}>✅ เก็บเงินสดแล้ว · 已收现金 {money(j.collect ?? 0)}</span>
                      : <span style={{ display: "inline-block", background: "#ffeb3b", color: "#7a1020", borderRadius: 8, padding: "5px 12px", fontSize: 16, fontWeight: 900, border: "2px solid #f59e0b" }}>💰 เก็บเงินสดหน้างาน · 现场收现金 {money(j.collect ?? 0)}</span>}
                  </div>
                )}
                {!(j.collect ?? 0) && (paid === "agent" || (showPrice && j.sale > 0)) && (
                  <div style={{ marginTop: 5 }}>
                    <span style={{ display: "inline-block", background: paid === "pending" ? "#fde68a" : "#dbeafe", color: paid === "pending" ? "#78350f" : "#1e40af", borderRadius: 8, padding: "4px 10px", fontSize: 14, fontWeight: 800 }}>
                      {paid === "pending" ? "💰 ยังไม่จ่าย · 未付" : paid === "paid" ? "✔ จ่ายแล้ว · 已付" : "🤝 ไม่เก็บ · 不收款"}{showPrice && j.sale > 0 ? ` ${money(j.sale)}` : ""}
                    </span>
                  </div>
                )}
                {(j.collect ?? 0) > 0 && showPrice && j.sale > 0 && <div style={{ fontSize: 12, color: "#475569", marginTop: 3, fontWeight: 700 }}>ราคา · 价格 {money(j.sale)}</div>}
              </div>
            </div>
          );
        })}
        {list.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontSize: 14 }}>ไม่มีงานตามที่เลือก</div>}
      </div>

      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 12, position: "relative", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <span style={{ background: "#fff", color: ACCENT, borderRadius: 10, padding: "6px 14px", fontSize: 16, fontWeight: 800 }}>👥 {list.length} เคส · {list.length} 件</span>
          {cashSum - gotSum > 0 && <span style={{ background: "#ffeb3b", color: "#7a1020", borderRadius: 10, padding: "6px 14px", fontSize: 16, fontWeight: 800 }}>💰 ต้องเก็บหน้างาน {cash.length - got.length} คน รวม {money(cashSum - gotSum)} บาท</span>}
          {gotSum > 0 && <span style={{ background: "#dcfce7", color: "#166534", borderRadius: 10, padding: "6px 14px", fontSize: 16, fontWeight: 800 }}>✅ เก็บเงินสดแล้ว {got.length} คน · 已收 {money(gotSum)} บาท</span>}
          {showPrice && total > 0 && <span style={{ background: "#e0e7ff", color: "#3730a3", borderRadius: 10, padding: "6px 14px", fontSize: 16, fontWeight: 800 }}>รวม · 合计 {money(total)} บาท</span>}
          {showPrice && unpaidSum > 0 && <span style={{ background: "#fde68a", color: "#78350f", borderRadius: 10, padding: "6px 14px", fontSize: 16, fontWeight: 800 }}>💰 ยังไม่จ่าย {unpaid.length} เคส · 未付 {money(unpaidSum)}</span>}
        </div>
        {/อาเต่า/.test(agent) && (
          <div style={{ textAlign: "right", lineHeight: 1.25, flex: "0 0 auto" }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: ACCENT, letterSpacing: 1 }}>诚信经营 · 用心服务</div>
            <div style={{ fontSize: 11, color: "#444" }}>ซื่อสัตย์ จริงใจ ใส่ใจบริการ</div>
            <div style={{ fontSize: 10, color: "#555", fontStyle: "italic" }}>Integrity in Business, Care in Service</div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-900/40 p-3" onClick={onClose}>
      <div className="w-full max-w-[560px] rounded-2xl bg-white p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-lime-700">🖼 Summary วีซ่ายาว — ส่งเอเจนซี่</h2>
          <button className="rounded-lg px-2 text-slate-400" onClick={onClose}>✕</button>
        </div>
        {agents.length === 0 ? <div className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">เดือนนี้ยังไม่มีงานที่ใส่ชื่อเอเย่นต์</div> : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500">เอเจนซี่</span>
              {agents.map((a) => <button key={a} type="button" className={chip(a === agent)} onClick={() => setAgent(a)}>{a} · {live.filter((j) => j.agent === a).length}</button>)}
            </div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500">งาน</span>
              <button type="button" className={chip(scope === "day")} onClick={() => setScope("day")}>วันเดียว</button>
              <button type="button" className={chip(scope === "month")} onClick={() => setScope("month")}>ทั้งเดือน</button>
              <button type="button" className={chip(scope === "pending")} onClick={() => setScope("pending")}>เฉพาะรอผล</button>
              {scope === "day" && days.length > 0 && (
                <select className="rounded-lg border border-slate-300 px-2 py-0.5 text-xs" value={day} onChange={(e) => setDayPick(e.target.value)}>
                  {days.map((d) => <option key={d} value={d}>{dm(d)} · {mine.filter((j) => j.day === d).length} เคส</option>)}
                </select>
              )}
              <label className="ml-auto flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />แสดงราคา</label>
            </div>

            {/* preview: the real 900 px sheet scaled to the panel; the captured copy sits off-screen */}
            <div className="overflow-auto rounded-xl border border-slate-200" style={{ maxHeight: "55vh" }}>
              <div style={{ width: 900, zoom: 0.59 }}>{sheet}</div>
            </div>
            <div style={{ position: "fixed", left: -10000, top: 0 }}><div ref={ref}>{sheet}</div></div>

            {error && <div className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700">{error}</div>}
            <div className="mt-3 flex gap-2">
              <button disabled={busy} className="flex-1 rounded-xl bg-lime-400 px-3 py-2 text-sm font-semibold text-lime-950 disabled:opacity-50" onClick={() => void share()}>{busy ? "กำลังทำรูป…" : "📤 ส่งรูป"}</button>
              <button disabled={busy} className="flex-1 rounded-xl bg-sky-100 px-3 py-2 text-sm font-semibold text-sky-800 disabled:opacity-50" onClick={() => void download()}>⬇️ ดาวน์โหลด</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
