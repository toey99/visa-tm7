"use client";

// /field — "โหมดหน้างาน": today's customers on a phone, nothing else.
// Loads only the text of each board (no pictures, no tools), so it opens fast on
// mobile data. One tap each for: arrived, cash / transfer received, who pays the VIP.
// Every tap is saved to the same board the desktop uses.

import { useCallback, useEffect, useMemo, useState } from "react";
import { seenKey, seenLabel, useSeenBefore } from "@/lib/history/client";
import { OFFICES, OFFICE_IDS, type OfficeId } from "@/lib/offices";

type Rec = { id: string; order: number; updatedAt?: string; cancelled?: boolean; movedTo?: string; arrived?: boolean; fields?: Record<string, unknown>; [k: string]: unknown };
type Row = { office: OfficeId; rec: Rec };

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => Number(String(v ?? "").replace(/[^\d.]/g, "")) || 0;
const money = (n: number) => Math.round(n).toLocaleString("en-US");
const bkkToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const toKey = (iso: string) => `${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(0, 4)}`;

export default function FieldPage() {
  const [day, setDay] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string>("");       // person id being saved
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"all" | "wait" | "money">("all");
  const [loadedAt, setLoadedAt] = useState("");
  const seenMap = useSeenBefore((rows ?? []).map((r) => (r.rec.fields as Record<string, unknown> | undefined)?.passportNo), day);

  useEffect(() => { setDay(bkkToday()); }, []);

  const load = useCallback(async (iso: string) => {
    if (!iso) return;
    setError("");
    try {
      const parts = await Promise.all(OFFICE_IDS.map(async (office) => {
        const r = await fetch(`/api/day?date=${toKey(iso)}&office=${office}`, { cache: "no-store" });
        if (!r.ok) throw new Error(`โหลด ${OFFICES[office].label} ไม่ได้ (HTTP ${r.status})`);
        const j = (await r.json()) as { people?: Rec[] };
        return (j.people ?? []).filter((p) => !p.cancelled && !p.movedTo).map((rec): Row => ({ office, rec }));
      }));
      setRows(parts.flat());
      setLoadedAt(new Date().toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { setRows(null); void load(day); }, [day, load]);
  // back from another app (LINE, camera) → show what changed meanwhile
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "visible" && !busy) void load(day); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [day, load, busy]);

  // one change to one person: show it at once, save, keep the server's copy (or roll back)
  async function patch(row: Row, change: (r: Rec) => Rec) {
    const cur = row.rec, next = change(cur);
    setBusy(cur.id); setError("");
    setRows((all) => (all ?? []).map((x) => (x.rec.id === cur.id && x.office === row.office ? { ...x, rec: next } : x)));
    try {
      const r = await fetch(`/api/day?date=${toKey(day)}&office=${row.office}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: 2, people: [next], bases: { [cur.id]: cur } }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      const saved = (j.people as Rec[] | undefined)?.find((p) => p.id === cur.id);
      if (saved) setRows((all) => (all ?? []).map((x) => (x.rec.id === cur.id && x.office === row.office ? { ...x, rec: saved } : x)));
    } catch (e) {
      setRows((all) => (all ?? []).map((x) => (x.rec.id === cur.id && x.office === row.office ? { ...x, rec: cur } : x)));
      setError(`บันทึกไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setBusy(""); }
  }
  const setFields = (r: Rec, f: Record<string, unknown>): Rec => ({ ...r, fields: { ...(r.fields ?? {}), ...f } });
  const toggleArrived = (row: Row) => patch(row, (r) => ({ ...r, arrived: !r.arrived }));
  const setPaid = (row: Row, how: "cash" | "transfer") => patch(row, (r) => {
    const f = r.fields ?? {};
    return s(f.paidHow) === how ? setFields(r, { paidHow: "pending", paidAmount: "" }) : setFields(r, { paidHow: how, paidAmount: s(f.paidAmount) || s(f.amount) });
  });
  const toggleVfsDoc = (row: Row) => patch(row, (r) => setFields(r, { vfsDoc: !(r.fields ?? {}).vfsDoc }));
  const toggleVipPay = (row: Row) => patch(row, (r) => setFields(r, { vipPay: s((r.fields ?? {}).vipPay) === "customer" ? "agent" : "customer" }));

  const all = rows ?? [];
  const stat = useMemo(() => {
    let arrived = 0, toCollect = 0, got = 0, waitN = 0;
    for (const { rec } of all) {
      const f = rec.fields ?? {};
      if (rec.arrived) arrived++;
      if (s(f.pay) === "collect") {
        const paid = s(f.paidHow) === "cash" || s(f.paidHow) === "transfer";
        if (paid) got += num(f.paidAmount) || num(f.amount); else { toCollect += num(f.amount); waitN++; }
      }
    }
    return { n: all.length, arrived, toCollect, got, waitN };
  }, [all]);

  const needle = q.trim().toUpperCase();
  const shown = all.filter(({ rec }) => {
    const f = rec.fields ?? {};
    if (only === "wait" && rec.arrived) return false;
    if (only === "money" && !(s(f.pay) === "collect" && s(f.paidHow) !== "cash" && s(f.paidHow) !== "transfer")) return false;
    if (!needle) return true;
    return `${s(f.lastName)} ${s(f.firstName)} ${s(f.chineseName)} ${s(f.passportNo)} ${s(f.agent)} ${s(f.subAgent)}`.toUpperCase().includes(needle);
  });
  const offices = OFFICE_IDS.filter((o) => shown.some((r) => r.office === o));
  const tab = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-semibold ${on ? "bg-violet-500 text-white" : "border border-slate-300 bg-white text-slate-700"}`;

  return (
    <main className="mx-auto max-w-[560px] space-y-3 p-3 pb-24">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-violet-700">📱 หน้างาน</h1>
        <div className="flex items-center gap-2">
          <input type="date" value={day} onChange={(e) => setDay(e.target.value || bkkToday())} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" />
          <button type="button" onClick={() => void load(day)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm" title="โหลดใหม่">↻</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-emerald-50 p-3"><div className="text-xs text-emerald-800">มาแล้ว</div><div className="text-2xl font-extrabold text-emerald-700">{stat.arrived}<span className="text-base font-semibold text-emerald-600"> / {stat.n} คน</span></div></div>
        <div className="rounded-2xl bg-amber-50 p-3"><div className="text-xs text-amber-800">ต้องเก็บอีก {stat.waitN} คน</div><div className="text-2xl font-extrabold text-amber-700">{money(stat.toCollect)}</div><div className="text-xs text-emerald-700">รับแล้ว {money(stat.got)}</div></div>
      </div>

      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 ค้นชื่อ / 中文 / เลขพาส / เอเย่นต์" className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base" />
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={tab(only === "all")} onClick={() => setOnly("all")}>ทั้งหมด {stat.n}</button>
        <button type="button" className={tab(only === "wait")} onClick={() => setOnly("wait")}>ยังไม่มา {stat.n - stat.arrived}</button>
        <button type="button" className={tab(only === "money")} onClick={() => setOnly("money")}>ยังไม่ได้เก็บ {stat.waitN}</button>
      </div>

      {error && <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
      {rows === null && !error && <div className="rounded-xl bg-white p-6 text-center text-sm text-slate-500">กำลังโหลด…</div>}
      {rows !== null && all.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">วันนี้ยังไม่มีลูกค้าบนบอร์ด</div>}

      {offices.map((o) => {
        const list = shown.filter((r) => r.office === o).sort((a, b) => a.rec.order - b.rec.order);
        return (
          <section key={o} className="space-y-2">
            <h2 className="sticky top-0 z-10 -mx-1 rounded-xl bg-violet-100 px-3 py-1.5 text-sm font-bold text-violet-900">{OFFICES[o].label} · {list.length} คน</h2>
            {list.map((row) => {
              const { rec } = row; const f = rec.fields ?? {};
              const collect = s(f.pay) === "collect", hold = s(f.pay) === "hold";
              const how = s(f.paidHow), paid = how === "cash" || how === "transfer";
              const saving = busy === rec.id;
              return (
                <article key={rec.id} className={`rounded-2xl border p-3 shadow-sm ${rec.arrived ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200 bg-white"} ${saving ? "opacity-70" : ""}`}>
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 inline-flex h-7 w-7 flex-none items-center justify-center rounded-full bg-violet-500 text-sm font-bold text-white">{rec.order}</span>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[15px] font-bold leading-tight text-slate-900">{[s(f.lastName), s(f.firstName)].filter(Boolean).join(" ") || "(ยังไม่มีชื่อ)"} <span className="font-sans text-lg font-normal">{s(f.chineseName)}</span></div>
                      <div className="mt-0.5 text-xs text-slate-500">{s(f.passportNo)}{s(f.agent) ? ` · ${s(f.agent)}` : ""}{s(f.subAgent) ? ` ↳ ${s(f.subAgent)}` : ""}</div>
                      <div className="mt-1 flex flex-wrap gap-1 text-xs font-semibold">
                        {row.office.startsWith("VFS") && <button type="button" disabled={saving} onClick={() => void toggleVfsDoc(row)} className={`rounded-md px-2 py-0.5 ${f.vfsDoc === true ? "bg-emerald-200 text-emerald-900" : "bg-amber-200 text-amber-900"}`}>{f.vfsDoc === true ? "✅ เอกสารอนุมัติแล้ว" : "⏳ เอกสารยังไม่ออก · แตะเมื่อออก"}</button>}
                        {seenMap[seenKey(f.passportNo)] && <span className="rounded-md bg-violet-100 px-2 py-0.5 text-violet-800">{seenLabel(seenMap[seenKey(f.passportNo)])}</span>}
                        {collect && <span className={`rounded-md px-2 py-0.5 ${paid ? "bg-emerald-100 text-emerald-800" : "bg-amber-200 text-amber-900"}`}>{paid ? `✔ รับแล้ว ${money(num(f.paidAmount) || num(f.amount))} (${how === "cash" ? "เงินสด" : "โอน"})` : `💰 เก็บ ${money(num(f.amount))}`}</span>}
                        {hold && <span className="rounded-md bg-violet-200 px-2 py-0.5 text-violet-900">🔒 รอโอน · hold พาส</span>}
                        {!collect && !hold && <span className="rounded-md bg-sky-100 px-2 py-0.5 text-sky-800">🤝 ไม่เก็บ</span>}
                        {f.vip === true && <button type="button" disabled={saving} onClick={() => void toggleVipPay(row)} className={`rounded-md px-2 py-0.5 ${s(f.vipPay) === "customer" ? "bg-emerald-200 text-emerald-900" : "bg-yellow-200 text-yellow-900"}`}>👑 VIP: {s(f.vipPay) === "customer" ? "ลูกค้าจ่ายเอง" : "บิลเอเย่นต์"} ⇄</button>}
                        {s(f.note) && <span className="rounded-md bg-slate-100 px-2 py-0.5 font-normal text-slate-600">📝 {s(f.note)}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button type="button" disabled={saving} onClick={() => void toggleArrived(row)} className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-bold ${rec.arrived ? "bg-emerald-500 text-white" : "border-2 border-emerald-300 bg-white text-emerald-700"}`}>{rec.arrived ? "✅ มาแล้ว" : "มาแล้ว?"}</button>
                    {collect && <button type="button" disabled={saving} onClick={() => void setPaid(row, "cash")} className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-bold ${how === "cash" ? "bg-amber-500 text-white" : "border-2 border-amber-300 bg-white text-amber-700"}`}>💵 เงินสด</button>}
                    {collect && <button type="button" disabled={saving} onClick={() => void setPaid(row, "transfer")} className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-bold ${how === "transfer" ? "bg-sky-500 text-white" : "border-2 border-sky-300 bg-white text-sky-700"}`}>📲 โอน</button>}
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}

      {loadedAt && <p className="text-center text-xs text-slate-400">ข้อมูล ณ {loadedAt} · กด ↻ เพื่อโหลดใหม่</p>}

      {/* always within reach of the thumb */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-slate-200 bg-white/95 px-3 pt-2" style={{ paddingBottom: "calc(8px + env(safe-area-inset-bottom))" }}>
        <a href="/single" className="flex-[1.4] rounded-xl bg-emerald-600 px-3 py-3 text-center text-sm font-bold text-white">＋ เพิ่มลูกค้า</a>
        <a href="/today" className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-3 text-center text-sm font-semibold text-slate-700">บอร์ดเต็ม</a>
      </div>
    </main>
  );
}
