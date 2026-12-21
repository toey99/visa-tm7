"use client";

// /visarun/ahead — table of visa-run customers booked ahead, to share with agents:
// day → car → flight and times, so the next booking picks a flight that fits a car already going.
// Never shows money. Agent names and customer names are each optional.

import { useEffect, useMemo, useRef, useState } from "react";
import type { AheadRow } from "@/lib/visarun/ahead";
import { CARS, carById } from "@/lib/visarun/cars";
import { captureNode, chatJpeg, downloadBlob } from "@/lib/today/clientTools";

const FONT = "system-ui, 'Noto Sans Thai', 'Noto Sans SC', 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
const MONO = "'Courier New', ui-monospace, monospace";
const WD_TH = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const WD_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const MON_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const wd = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const dayTh = (d: string) => `${WD_TH[wd(d)]} ${Number(d.slice(8, 10))} ${MON_TH[Number(d.slice(5, 7)) - 1]}`;
const dayZh = (d: string) => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日 ${WD_ZH[wd(d)]}`;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const chip = (on: boolean) => `rounded-full px-3 py-1 text-xs font-semibold ${on ? "bg-cyan-500 text-white" : "border border-slate-300 bg-white text-slate-700"}`;
// soft tint per car so the same car reads as one block across the sheet
const TINT = ["#e0f2fe", "#dcfce7", "#ede9fe", "#ffe4e6", "#fef9c3", "#cffafe", "#ffedd5", "#fae8ff", "#fecdd3"];

type Line = { flight: string; land: string; returnBy: string; name: string; cn: string; agent: string; run30: boolean; n: number };
type CarBlock = { key: string; label: string; seats: number; used: number; tint: string; lines: Line[] };
type DayBlock = { day: string; people: number; cars: CarBlock[] };

export default function RunAheadPage() {
  const [rows, setRows] = useState<AheadRow[] | null>(null);
  const [today, setToday] = useState("");
  const [error, setError] = useState("");
  const [span, setSpan] = useState(30);
  const [agent, setAgent] = useState("");          // "" = every agent
  const [showAgent, setShowAgent] = useState(false);
  const [showNames, setShowNames] = useState(true);
  const [showCar, setShowCar] = useState(true);     // off = one plain list per day: flights and times only, no car name / plate / seats
  const [withToday, setWithToday] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRows(null); setError("");
    fetch(`/api/visarun/ahead?days=${span}`, { cache: "no-store" }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setRows(j.rows); setToday(j.today); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [span]);

  const agents = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.agent).filter(Boolean))).sort(), [rows]);
  const list = useMemo(() => (rows ?? []).filter((r) => (withToday || r.day > today) && (!agent || r.agent === agent)), [rows, withToday, today, agent]);

  const days = useMemo<DayBlock[]>(() => {
    const out: DayBlock[] = [];
    for (const day of Array.from(new Set(list.map((r) => r.day))).sort()) {
      const mine = list.filter((r) => r.day === day);
      // seats are counted over EVERY agent's riders that day, even when one agent is filtered
      const all = (rows ?? []).filter((r) => r.day === day);
      const keys = !showCar ? ["*"] : Array.from(new Set(mine.map((r) => (r.car ? `${r.car}${r.trip ? "#2" : ""}` : "")))).sort((a, b) => (a || "~").localeCompare(b || "~"));
      const cars = keys.map((key): CarBlock => {
        const id = key.split("#")[0];
        const c = carById(id);
        const inCar = (r: AheadRow) => !showCar || (r.car ? `${r.car}${r.trip ? "#2" : ""}` : "") === key;
        const riders = mine.filter(inCar).sort((a, b) => (a.land || "99").localeCompare(b.land || "99") || a.flight.localeCompare(b.flight));
        const lines: Line[] = [];
        for (const r of riders) {
          const l: Line = { flight: r.flight, land: r.land, returnBy: r.returnBy, name: r.name, cn: r.cn, agent: r.agent, run30: r.run30, n: 1 };
          // names hidden → people on the same flight (and agent, when shown) collapse into one line with a head count
          const same = !showNames ? lines.find((x) => x.flight === l.flight && x.land === l.land && x.returnBy === l.returnBy && x.run30 === l.run30 && (!showAgent || x.agent === l.agent)) : undefined;
          if (same) same.n += 1; else lines.push(l);
        }
        return {
          key, lines, seats: showCar ? c?.seats ?? 0 : 0, used: all.filter(inCar).length,
          label: !showCar ? "" : c ? `🚗 ${c.name} · ${c.plate}${key.includes("#2") ? " · รอบ 2 第二趟" : ""}` : "⏳ ยังไม่จัดรถ · 未排车",
          tint: c ? TINT[CARS.findIndex((x) => x.id === c.id) % TINT.length] : "#f1f5f9",
        };
      });
      out.push({ day, people: mine.length, cars });
    }
    return out;
  }, [list, rows, showNames, showAgent, showCar]);

  const total = list.length;
  const title = agent && showAgent ? `🏢 ${agent}` : "";
  const fileBase = `visarun_booked_${today}${agent ? `_${agent}` : ""}`;

  async function png(share: boolean) {
    if (!ref.current || !total) return;
    setBusy(true); setMsg("");
    try {
      const png = await captureNode(ref.current);
      if (!png) throw new Error("ทำรูปไม่สำเร็จ ลองอีกครั้ง");
      const b = await chatJpeg(png).catch(() => png);   // JPEG: small enough for chat apps
      const file = new File([b], `${fileBase}.jpg`, { type: b.type || "image/jpeg" });
      if (share && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else downloadBlob(b, `${fileBase}.jpg`);
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  function csv() {
    const esc = (v: string | number) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["วันที่", "รถ", "ที่นั่ง (ใช้/ทั้งหมด)", "flight ขาไป", "ลงเชียงราย", "ถึงสนามบินก่อน", "ประเภท", ...(showNames ? ["ชื่อ", "中文"] : ["จำนวนคน"]), ...(showAgent ? ["เอเจนซี่"] : [])];
    const body = days.flatMap((d) => d.cars.flatMap((c) => c.lines.map((l) => [dm(d.day), c.label.replace(/^\S+\s/, ""), c.seats ? `${c.used}/${c.seats}` : "", l.flight, l.land, l.returnBy, l.run30 ? "run + 30 วัน" : "run", ...(showNames ? [l.name, l.cn] : [l.n]), ...(showAgent ? [l.agent] : [])])));
    downloadBlob(new Blob(["﻿" + [head, ...body].map((r) => r.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), `${fileBase}.csv`);
  }
  async function copy() {
    const t = [`🚗 Visa Run จองล่วงหน้า · 已预订 (${dm(today)})`, ...days.flatMap((d) => ["", `📅 ${dayTh(d.day)} · ${dayZh(d.day)} · ${d.people} คน`, ...d.cars.flatMap((c) => [`${c.label}${c.seats ? ` · ${c.used}/${c.seats}` : ""}`, ...c.lines.map((l) => `  ${l.flight || "flight ?"} ลง ${l.land || "?"} · กลับก่อน ${l.returnBy || "?"}${showNames ? ` · ${[l.name, l.cn].filter(Boolean).join(" ")}` : ` · ${l.n} คน`}${l.run30 ? " · +30" : ""}${showAgent && l.agent ? ` · ${l.agent}` : ""}`)])])].join("\n");
    try { await navigator.clipboard.writeText(t); setMsg("คัดลอกแล้ว"); } catch { setMsg("คัดลอกไม่ได้"); }
  }

  const th: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: "#0e7490", padding: "6px 8px", textAlign: "center", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { fontSize: 15, color: "#0f172a", padding: "7px 8px", textAlign: "center", whiteSpace: "nowrap" };
  const cols = `92px 82px 104px ${showNames ? "1fr" : "90px 1fr"}${showAgent ? " 130px" : ""}`;

  const sheet = (
    <div style={{ width: 900, padding: 20, background: "linear-gradient(135deg,#ecfeff 0%,#e0f2fe 55%,#fef9c3 100%)", fontFamily: FONT, boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "linear-gradient(120deg,#67e8f9,#a5f3fc 60%,#fde68a)", color: "#083344", borderRadius: 16, padding: "14px 20px", boxShadow: "0 4px 14px rgba(0,0,0,.10)" }}>
        <div>
          <div style={{ fontSize: 23, fontWeight: 800, lineHeight: 1.15 }}>🚗 VISA RUN · จองล่วงหน้า{title && <span style={{ marginLeft: 10, fontSize: 15, background: "rgba(255,255,255,.65)", borderRadius: 999, padding: "3px 12px", verticalAlign: "middle" }}>{title}</span>}</div>
          <div style={{ fontSize: 13, marginTop: 4 }}>{showCar ? <>ตารางรถและไฟลต์ที่จองไว้แล้ว · 已预订的车辆与航班 — จองไฟลต์ให้ตรงกับรถที่มีอยู่ · 请尽量订相同时段的航班</> : "ไฟลต์และเวลาที่จองไว้แล้ว · 已预订的航班与时间"}</div>
        </div>
        <div style={{ textAlign: "right", flex: "0 0 auto", marginLeft: 12 }}>
          <div style={{ fontSize: 12 }}>อัปเดต · 更新</div>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{dm(today)}</div>
        </div>
      </div>

      {days.map((d) => (
        <div key={d.day} style={{ background: "rgba(255,255,255,.96)", borderRadius: 16, padding: "12px 14px", marginTop: 12, boxShadow: "0 2px 10px rgba(0,0,0,.05)" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 20, fontWeight: 800, color: "#0e7490" }}>📅 {dayTh(d.day)}</span>
            <span style={{ fontSize: 15, color: "#475569" }}>{dayZh(d.day)}</span>
            <span style={{ marginLeft: "auto", background: "#cffafe", color: "#155e75", borderRadius: 999, padding: "2px 12px", fontSize: 14, fontWeight: 800 }}>👥 {d.people} คน · {d.people} 人</span>
          </div>
          {d.cars.map((c) => {
            const free = c.seats ? c.seats - c.used : 0;
            return (
              <div key={c.key} style={{ marginTop: 10, borderRadius: 12, overflow: "hidden", border: "1px solid #e2e8f0" }}>
                {showCar && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, background: c.tint, padding: "7px 12px" }}>
                  <span style={{ fontSize: 15, fontWeight: 800, color: "#0f172a" }}>{c.label}</span>
                  {c.seats > 0 && <span style={{ marginLeft: "auto", fontSize: 13, fontWeight: 800, color: free > 0 ? "#166534" : "#9f1239", background: "#fff", borderRadius: 999, padding: "2px 10px" }}>{c.used}/{c.seats} ที่นั่ง · {free > 0 ? `ว่าง ${free} · 余 ${free} 位` : "เต็ม · 已满"}</span>}
                </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: cols, background: "#f8fafc" }}>
                  <div style={th}>flight ขาไป<br />去程航班</div><div style={th}>ลงเชียงราย<br />到达清莱</div><div style={th}>ถึงสนามบินก่อน<br />返回机场前</div>
                  {!showNames && <div style={th}>จำนวน<br />人数</div>}
                  <div style={{ ...th, textAlign: "left" }}>{showNames ? <>ชื่อลูกค้า<br />客户</> : <>ประเภท<br />类型</>}</div>
                  {showAgent && <div style={th}>เอเจนซี่<br />代理</div>}
                </div>
                {c.lines.map((l, i) => (
                  <div key={i} style={{ display: "grid", gridTemplateColumns: cols, alignItems: "center", borderTop: "1px solid #eef2f7" }}>
                    <div style={{ ...td, fontWeight: 800, fontFamily: MONO }}>{l.flight || "—"}</div>
                    <div style={{ ...td, fontWeight: 700 }}>{l.land || "—"}</div>
                    <div style={{ ...td, fontWeight: 700 }}>{l.returnBy || "—"}</div>
                    {!showNames && <div style={{ ...td, fontWeight: 800 }}>{l.n}</div>}
                    <div style={{ ...td, textAlign: "left", whiteSpace: "normal" }}>
                      {showNames && <><span style={{ fontFamily: MONO, fontWeight: 700 }}>{l.name || "—"}</span>{l.cn && <span style={{ marginLeft: 8, fontSize: 17 }}>{l.cn}</span>}</>}
                      {l.run30 ? <span style={{ marginLeft: showNames ? 8 : 0, background: "#fef3c7", color: "#92400e", borderRadius: 6, padding: "1px 7px", fontSize: 12, fontWeight: 800 }}>🐰 run + 30 วัน</span> : !showNames ? <span style={{ fontSize: 13, color: "#475569" }}>visa run</span> : null}
                    </div>
                    {showAgent && <div style={{ ...td, fontSize: 13, fontWeight: 700, color: "#6d28d9", whiteSpace: "normal" }}>{l.agent || "—"}</div>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ))}
      {days.length === 0 && <div style={{ background: "#fff", borderRadius: 16, padding: 30, marginTop: 12, textAlign: "center", color: "#94a3b8" }}>ยังไม่มีลูกค้าจองล่วงหน้า · 暂无预订</div>}

      <div style={{ marginTop: 12, fontSize: 12.5, color: "#475569", lineHeight: 1.5 }}>
        รถเริ่มรับที่สนามบินเชียงราย 09:30 น. แนะนำจองขากลับหลัง 19:00 น. · 清莱机场 09:30 起接机，建议订 19:00 以后的返程航班 · ตารางอาจเปลี่ยนแปลง โปรดยืนยันกับเจ้าหน้าที่ก่อนจองตั๋ว · 以工作人员确认为准
      </div>
    </div>
  );

  return (
    <main className="mx-auto max-w-[980px] space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-cyan-700">🚗 Visa Run — ตารางจองล่วงหน้า (ส่งเอเจนซี่)</h1>
        <a href="/visarun" className="text-sm text-indigo-600">← บอร์ด visa run</a>
      </div>
      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500">ช่วง</span>
          {[7, 14, 30, 60].map((n) => <button key={n} type="button" className={chip(span === n)} onClick={() => setSpan(n)}>{n} วัน</button>)}
          <label className="ml-2 flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={withToday} onChange={(e) => setWithToday(e.target.checked)} />รวมวันนี้</label>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500">เอเจนซี่</span>
          <button type="button" className={chip(!agent)} onClick={() => setAgent("")}>ทุกเจ้า</button>
          {agents.map((a) => <button key={a} type="button" className={chip(agent === a)} onClick={() => setAgent(a)}>{a}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm text-slate-700">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={showAgent} onChange={(e) => setShowAgent(e.target.checked)} />ใส่ชื่อเอเจนซี่ในตาราง</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={showCar} onChange={(e) => setShowCar(e.target.checked)} />แสดงรถ (ไม่ติ๊ก = ไม่มีชื่อรถ ทะเบียน ที่นั่ง)</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} />ใส่ชื่อลูกค้า (ไม่ติ๊ก = นับเป็นจำนวนคนต่อไฟลต์)</label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button disabled={busy || !total} className="rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" onClick={() => void png(true)}>{busy ? "กำลังทำรูป…" : "📤 ส่งรูป"}</button>
          <button disabled={busy || !total} className="rounded-xl bg-sky-100 px-4 py-2 text-sm font-semibold text-sky-800 disabled:opacity-50" onClick={() => void png(false)}>⬇️ รูป</button>
          <button disabled={!total} className="rounded-xl bg-emerald-100 px-4 py-2 text-sm font-semibold text-emerald-800 disabled:opacity-50" onClick={csv}>⬇️ Excel (.csv)</button>
          <button disabled={!total} className="rounded-xl bg-violet-100 px-4 py-2 text-sm font-semibold text-violet-800 disabled:opacity-50" onClick={() => void copy()}>📋 คัดลอกข้อความ</button>
          <span className="text-sm text-slate-500">{rows === null && !error ? "กำลังโหลด…" : `${total} คน · ${days.length} วัน`} {msg}</span>
        </div>
        {error && <div className="rounded-lg bg-rose-50 px-3 py-1.5 text-sm text-rose-700">{error}</div>}
      </section>

      <div className="overflow-auto rounded-xl border border-slate-200 bg-white">
        <div ref={ref} style={{ width: 900 }}>{sheet}</div>
      </div>
    </main>
  );
}
