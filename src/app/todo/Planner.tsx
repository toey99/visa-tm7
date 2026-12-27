"use client";
// The four extra tabs of /todo — ปฏิทิน · นิสัย · โน้ต · ทบทวน — for whichever box is open
// (the office's shared one, or the signed-in account's own).
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Box, Todo } from "@/lib/todo/store";
import type { Planner as PlannerData, Note } from "@/lib/todo/planner";
import type { Moment } from "@/lib/todo/moments";

export type PlannerTab = "cal" | "habit" | "note" | "refl";
const WD = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MOODS = ["แย่", "เหนื่อย", "เฉย ๆ", "ดี", "ดีมาก"];
const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => { const t = utc(d); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const nice = (d: string) => `${WD[utc(d).getUTCDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
const EMPTY: PlannerData = { habits: [], notes: [], refl: {} };
const card = "rounded-2xl border-2 border-white bg-white/90 p-3 shadow-sm";
const navBtn = "h-9 w-9 shrink-0 rounded-full bg-white text-lg font-bold text-slate-600 ring-1 ring-slate-200 disabled:opacity-30";
const field = "w-full rounded-xl border-2 border-slate-100 bg-white px-3 py-2 text-base outline-none focus:border-pink-300";

export default function Planner({ tab, box, today, items, moments, onAddOn }: { tab: PlannerTab; box: Box; today: string; items: Todo[]; moments: Moment[]; onAddOn: (day: string) => void }) {
  const [p, setP] = useState<PlannerData>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/todo/planner?box=${box}`, { cache: "no-store" });
      const j = (await r.json()) as { planner?: PlannerData; error?: string };
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setP(j.planner ?? EMPTY); setLoaded(true); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }, [box]);
  useEffect(() => { setLoaded(false); setP(EMPTY); void load(); }, [load]);

  const post = useCallback(async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true);
    try {
      const r = await fetch("/api/todo/planner", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, box }) });
      const j = (await r.json()) as { planner?: PlannerData; error?: string };
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      if (j.planner) setP(j.planner);
      setErr(""); setBusy(false); return true;
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); return false; }
  }, [box]);

  if (!today) return <p className="mt-6 text-center text-sm text-slate-500">กำลังโหลด…</p>;
  return (
    <div className="mt-3">
      {err && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">ผิดพลาด: {err}</p>}
      {tab === "cal" && <Cal today={today} items={items} moments={moments} onAddOn={onAddOn} />}
      {tab !== "cal" && !loaded && !err && <p className="mt-6 text-center text-sm text-slate-500">กำลังโหลด…</p>}
      {tab === "habit" && loaded && <Habits p={p} today={today} busy={busy} post={post} />}
      {tab === "note" && loaded && <Notes p={p} busy={busy} post={post} />}
      {tab === "refl" && loaded && <Reflect key={box} p={p} today={today} busy={busy} post={post} />}
    </div>
  );
}

type Post = (body: Record<string, unknown>) => Promise<boolean>;

// ---------- ปฏิทิน: the task list laid out on a month ----------
function Cal({ today, items, moments, onAddOn }: { today: string; items: Todo[]; moments: Moment[]; onAddOn: (day: string) => void }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [sel, setSel] = useState(today);
  const byDay = useMemo(() => {
    const m = new Map<string, Todo[]>();
    for (const t of items) { const a = m.get(t.due); if (a) a.push(t); else m.set(t.due, [t]); }
    return m;
  }, [items]);
  const flights = useMemo(() => {
    const m = new Map<string, Moment[]>();
    for (const x of moments) { const a = m.get(x.day); if (a) a.push(x); else m.set(x.day, [x]); }
    return m;
  }, [moments]);
  const landings = flights.get(sel) ?? [];
  const first = `${month}-01`;
  const start = addDays(first, -utc(first).getUTCDay());
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const rows = cells[35].slice(0, 7) === month ? cells : cells[28].slice(0, 7) === month ? cells.slice(0, 35) : cells.slice(0, 28);
  const shift = (n: number) => { const t = utc(first); t.setUTCMonth(t.getUTCMonth() + n); setMonth(t.toISOString().slice(0, 7)); };
  const list = (byDay.get(sel) ?? []).slice().sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99"));
  return (
    <>
      <div className={card}>
        <div className="mb-2 flex items-center gap-2">
          <button type="button" className={navBtn} onClick={() => shift(-1)} aria-label="เดือนก่อน">‹</button>
          <h2 className="flex-1 text-center text-base font-extrabold text-slate-800">{MONTHS[Number(month.slice(5, 7)) - 1]} {Number(month.slice(0, 4)) + 543}</h2>
          <button type="button" className={navBtn} onClick={() => shift(1)} aria-label="เดือนถัดไป">›</button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {WD.map((w) => <div key={w} className="text-xs font-bold text-slate-400">{w}</div>)}
          {rows.map((d) => {
            const ts = byDay.get(d) ?? [], open = ts.filter((t) => !t.done).length, late = open > 0 && d < today;
            return (
              <button key={d} type="button" onClick={() => { setSel(d); setMonth(d.slice(0, 7)); }} className={`flex flex-col items-center rounded-xl py-1 ${d === sel ? "bg-pink-500 text-white" : d === today ? "bg-amber-100 text-amber-900" : d.slice(0, 7) !== month ? "text-slate-300" : "text-slate-700"}`}>
                <span className="text-sm font-bold">{Number(d.slice(8, 10))}{flights.has(d) ? " ✈️" : ""}</span>
                <span className={`h-4 text-[10px] font-extrabold leading-4 ${d === sel ? "text-white" : late ? "text-pink-600" : "text-violet-600"}`}>{open > 0 ? `${open} งาน` : ts.length > 0 ? "✓" : ""}</span>
              </button>
            );
          })}
        </div>
        {sel !== today && <button type="button" onClick={() => { setSel(today); setMonth(today.slice(0, 7)); }} className="mt-2 rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-600 ring-1 ring-slate-200">กลับมาวันนี้</button>}
      </div>
      <div className={`${card} mt-3`}>
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-sm font-extrabold text-slate-700">{sel === today ? "วันนี้" : nice(sel)} · {list.length} งาน</h2>
          <button type="button" onClick={() => onAddOn(sel)} className="rounded-xl bg-pink-500 px-3 py-1.5 text-sm font-extrabold text-white">+ เพิ่มงานวันนี้</button>
        </div>
        {landings.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {landings.map((m) => (
              <li key={`${m.time}|${m.flight}`} className="rounded-xl bg-sky-50 p-2 text-sm">
                <span className="font-extrabold text-sky-800">✈️ {m.time || "ยังไม่ใส่เวลา"} เครื่องลงเชียงราย{m.flight ? ` · ${m.flight}` : ""} · {m.count} คน</span>
                {m.names.length > 0 && <span className="block break-words text-xs text-slate-500">{m.names.join(", ")}</span>}
              </li>
            ))}
          </ul>
        )}
        {list.length === 0 ? <p className="mt-2 text-sm text-slate-500">{landings.length > 0 ? "ไม่มีงานค้างอื่นในวันนี้" : "ยังไม่มีงานในวันนี้"}</p> : (
          <ul className="mt-2 space-y-1.5">
            {list.map((t) => (
              <li key={t.id} className="flex items-start gap-2 text-sm">
                <span className="w-12 shrink-0 font-bold text-violet-700">{t.time ?? "—"}</span>
                <span className={`min-w-0 flex-1 break-words ${t.done ? "text-slate-400 line-through" : "font-semibold text-slate-800"}`}>{t.text}{t.note ? <span className="block text-xs font-normal text-slate-500">{t.note}</span> : null}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-slate-400">ติ๊กเสร็จ เลื่อนวัน หรือลบ ได้ที่แท็บงานค้าง</p>
      </div>
    </>
  );
}

// ---------- นิสัย: tick once a day, see the week ----------
function Habits({ p, today, busy, post }: { p: PlannerData; today: string; busy: boolean; post: Post }) {
  const [name, setName] = useState("");
  const [week, setWeek] = useState(0);
  const start = addDays(today, -utc(today).getUTCDay() + week * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const streak = (done: Record<string, true>) => { let d = done[today] ? today : addDays(today, -1), n = 0; while (done[d]) { n++; d = addDays(d, -1); } return n; };
  const add = async () => { if (name.trim() && (await post({ habit: { name } }))) setName(""); };
  return (
    <>
      <div className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void add(); }} placeholder="นิสัยที่อยากทำทุกวัน เช่น ดื่มน้ำ 2 ลิตร" className={field} aria-label="นิสัยใหม่" />
        <button type="button" disabled={busy || !name.trim()} onClick={add} className="shrink-0 rounded-xl bg-pink-500 px-4 text-sm font-extrabold text-white disabled:opacity-40">+ เพิ่ม</button>
      </div>
      <div className={`${card} mt-3`}>
        <div className="mb-2 flex items-center gap-2">
          <button type="button" className={navBtn} onClick={() => setWeek(week - 1)} aria-label="สัปดาห์ก่อน">‹</button>
          <h2 className="flex-1 text-center text-sm font-extrabold text-slate-700">{nice(days[0])} – {nice(days[6])}</h2>
          <button type="button" className={navBtn} disabled={week >= 0} onClick={() => setWeek(week + 1)} aria-label="สัปดาห์ถัดไป">›</button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {days.map((d) => <div key={d} className={`rounded-lg py-0.5 text-xs font-bold ${d === today ? "bg-amber-100 text-amber-900" : "text-slate-400"}`}>{WD[utc(d).getUTCDay()]}<br />{Number(d.slice(8, 10))}</div>)}
        </div>
        {p.habits.length === 0 && <p className="mt-3 text-sm text-slate-500">ยังไม่มีนิสัยที่ติดตาม เพิ่มที่ช่องด้านบน แล้วแตะช่องของแต่ละวันเมื่อทำสำเร็จ</p>}
        {p.habits.map((h) => (
          <div key={h.id} className="mt-3 border-t border-slate-100 pt-2">
            <div className="mb-1.5 flex items-baseline gap-2">
              <span className="min-w-0 flex-1 break-words font-bold text-slate-800">{h.name}</span>
              <span className="shrink-0 text-xs font-bold text-emerald-600">ต่อเนื่อง {streak(h.done)} วัน</span>
              <button type="button" disabled={busy} onClick={() => { if (window.confirm(`ลบนิสัย "${h.name}" ?`)) void post({ delete: { kind: "habit", id: h.id } }); }} className="shrink-0 text-xs text-slate-400 underline">ลบ</button>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {days.map((d) => {
                const on = !!h.done[d];
                return <button key={d} type="button" disabled={busy || d > today} onClick={() => post({ tick: { id: h.id, day: d, on: !on } })} aria-pressed={on} aria-label={`${h.name} ${nice(d)}`} className={`mx-auto h-10 w-full max-w-10 rounded-xl border-2 text-base font-extrabold disabled:opacity-30 ${on ? "border-emerald-400 bg-emerald-400 text-white" : "border-slate-200 bg-white text-transparent"}`}>✓</button>;
              })}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------- โน้ต ----------
function Notes({ p, busy, post }: { p: PlannerData; busy: boolean; post: Post }) {
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Partial<Note> | null>(null);
  const shown = p.notes.filter((n) => !q.trim() || `${n.title} ${n.body}`.toLowerCase().includes(q.trim().toLowerCase()));
  const save = async () => { if (edit && (await post({ note: { id: edit.id, title: edit.title ?? "", body: edit.body ?? "" } }))) setEdit(null); };
  if (edit) return (
    <div className={`${card} space-y-2`}>
      <input value={edit.title ?? ""} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="หัวข้อ" className={`${field} font-bold`} aria-label="หัวข้อโน้ต" />
      <textarea value={edit.body ?? ""} onChange={(e) => setEdit({ ...edit, body: e.target.value })} placeholder="เขียนโน้ตที่นี่" rows={10} className={field} aria-label="เนื้อหาโน้ต" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || !(edit.title ?? "").trim() && !(edit.body ?? "").trim()} onClick={save} className="rounded-xl bg-pink-500 px-5 py-2 text-sm font-extrabold text-white disabled:opacity-40">บันทึก</button>
        <button type="button" onClick={() => setEdit(null)} className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-600 ring-1 ring-slate-200">ยกเลิก</button>
        {edit.id && <button type="button" disabled={busy} onClick={async () => { if (window.confirm("ลบโน้ตนี้ ?") && (await post({ delete: { kind: "note", id: edit.id } }))) setEdit(null); }} className="ml-auto text-sm text-slate-400 underline">ลบ</button>}
      </div>
    </div>
  );
  return (
    <>
      <div className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาโน้ต" className={field} aria-label="ค้นหาโน้ต" />
        <button type="button" onClick={() => setEdit({})} className="shrink-0 rounded-xl bg-pink-500 px-4 text-sm font-extrabold text-white">+ เขียนโน้ต</button>
      </div>
      {shown.length === 0 && <p className="mt-6 text-center text-sm text-slate-500">{q.trim() ? "ไม่พบโน้ตที่ค้นหา" : "ยังไม่มีโน้ต"}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {shown.map((n) => (
          <button key={n.id} type="button" onClick={() => setEdit(n)} className="min-h-24 overflow-hidden rounded-2xl border-2 border-amber-100 bg-amber-50 p-3 text-left">
            <span className="block break-words font-bold text-slate-800">{n.title || "ไม่มีหัวข้อ"}</span>
            <span className="mt-1 line-clamp-4 whitespace-pre-wrap break-words text-sm text-slate-600">{n.body}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// ---------- ทบทวน: a short look back at the day ----------
function Reflect({ p, today, busy, post }: { p: PlannerData; today: string; busy: boolean; post: Post }) {
  const [day, setDay] = useState(today);
  const saved = p.refl[day];
  const [mood, setMood] = useState(0), [good, setGood] = useState(""), [better, setBetter] = useState(""), [next, setNext] = useState("");
  const [note, setNote] = useState("");
  // fill the form when the day changes (or its saved copy arrives)
  useEffect(() => { setMood(saved?.mood ?? 0); setGood(saved?.good ?? ""); setBetter(saved?.better ?? ""); setNext(saved?.next ?? ""); setNote(""); }, [day, saved?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = mood !== (saved?.mood ?? 0) || good !== (saved?.good ?? "") || better !== (saved?.better ?? "") || next !== (saved?.next ?? "");
  const save = async () => { if (await post({ refl: { day, mood, good, better, next } })) setNote("บันทึกแล้ว"); };
  const past = Object.entries(p.refl).filter(([d]) => d !== day).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
  const Q = ({ label, v, set }: { label: string; v: string; set: (s: string) => void }) => (
    <label className="mt-3 block text-sm font-bold text-slate-700">{label}
      <textarea value={v} onChange={(e) => { set(e.target.value); setNote(""); }} rows={3} className={`${field} mt-1 font-normal`} />
    </label>
  );
  return (
    <>
      <div className={card}>
        <div className="mb-2 flex items-center gap-2">
          <button type="button" className={navBtn} onClick={() => setDay(addDays(day, -1))} aria-label="วันก่อน">‹</button>
          <h2 className="flex-1 text-center text-sm font-extrabold text-slate-700">{day === today ? `วันนี้ · ${nice(day)}` : nice(day)}</h2>
          <button type="button" className={navBtn} disabled={day >= today} onClick={() => setDay(addDays(day, 1))} aria-label="วันถัดไป">›</button>
        </div>
        <div className="text-sm font-bold text-slate-700">วันนี้รู้สึกอย่างไร</div>
        <div className="mt-1 grid grid-cols-5 gap-1">
          {MOODS.map((m, i) => <button key={m} type="button" aria-pressed={mood === i + 1} onClick={() => { setMood(mood === i + 1 ? 0 : i + 1); setNote(""); }} className={`rounded-full px-1 py-1.5 text-xs font-bold ${mood === i + 1 ? "bg-violet-500 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{m}</button>)}
        </div>
        {Q({ label: "วันนี้ภูมิใจหรือขอบคุณอะไร", v: good, set: setGood })}
        {Q({ label: "อะไรที่อยากทำให้ดีขึ้น", v: better, set: setBetter })}
        {Q({ label: "พรุ่งนี้จะโฟกัสเรื่องอะไร", v: next, set: setNext })}
        <div className="mt-3 flex items-center gap-3">
          <button type="button" disabled={busy || !changed} onClick={save} className="rounded-xl bg-pink-500 px-5 py-2 text-sm font-extrabold text-white disabled:opacity-40">บันทึก</button>
          <span className="text-sm text-emerald-600">{note}</span>
          {changed && <span className="text-sm text-amber-700">ยังไม่ได้บันทึก</span>}
        </div>
      </div>
      {past.length > 0 && (
        <div className={`${card} mt-3`}>
          <h2 className="text-sm font-extrabold text-slate-700">บันทึกย้อนหลัง</h2>
          <ul className="mt-1 divide-y divide-slate-100">
            {past.map(([d, r]) => (
              <li key={d}>
                <button type="button" onClick={() => setDay(d)} className="block w-full py-2 text-left">
                  <span className="text-sm font-bold text-slate-800">{nice(d)}{r.mood ? <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-700">{MOODS[r.mood - 1]}</span> : null}</span>
                  <span className="block truncate text-sm text-slate-500">{r.good || r.better || r.next || ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
