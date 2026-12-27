"use client";
// /todo — 📝 งานค้าง: what must be done today, what is late, what is coming
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Box, Todo } from "@/lib/todo/store";
import Planner, { type PlannerTab } from "./Planner";
import type { Moment } from "@/lib/todo/moments";

const WD = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const addDays = (d: string, n: number) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const nice = (d: string) => `${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
const nowHM = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(11, 16);

export default function TodoPage() {
  const [items, setItems] = useState<Todo[]>([]);
  const [today, setToday] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState(""), [due, setDue] = useState(""), [time, setTime] = useState(""), [note, setNote] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [hm, setHm] = useState(nowHM());
  // ⏰ booked-ahead moments (visa-run landings), read from the run boards — office box only
  const [moments, setMoments] = useState<Moment[]>([]);
  useEffect(() => {
    let off = false;
    const get = () => fetch("/api/todo/moments?days=45", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j: { moments?: Moment[] } | null) => { if (!off && j?.moments) setMoments(j.moments); }).catch(() => {});
    void get();
    const t = setInterval(get, 600_000);
    return () => { off = true; clearInterval(t); };
  }, []);
  // which list is open (office / own) and which tab — remembered on this device
  const [box, setBoxState] = useState<Box>("work");
  const [tab, setTabState] = useState<"todo" | PlannerTab>("todo");
  useEffect(() => {
    try {
      const b = localStorage.getItem("todo.box"), t = localStorage.getItem("todo.tab");
      if (b === "me") setBoxState("me");
      if (t === "cal" || t === "habit" || t === "note" || t === "refl") setTabState(t);
    } catch { /* private mode */ }
  }, []);
  const setBox = (b: Box) => { if (b !== box) setItems([]); setBoxState(b); try { localStorage.setItem("todo.box", b); } catch { /* ignore */ } };
  const setTab = (t: "todo" | PlannerTab) => { setTabState(t); try { localStorage.setItem("todo.tab", t); } catch { /* ignore */ } };

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/todo?box=${box}`, { cache: "no-store" });
      const j = (await r.json()) as { items?: Todo[]; today?: string; error?: string };
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setItems(j.items ?? []); setToday(j.today ?? ""); setDue((d) => d || j.today || ""); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }, [box]);
  useEffect(() => { void load(); const t = setInterval(() => { setHm(nowHM()); void load(); }, 60_000); return () => clearInterval(t); }, [load]);

  async function post(body: unknown) {
    setBusy(true);
    try {
      const r = await fetch("/api/todo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(body as object), box }) });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }
  async function add() {
    if (!text.trim()) return;
    await post({ item: { text, due: due || today, time: time || undefined, note } });
    setText(""); setTime(""); setNote("");
  }
  const toggle = (t: Todo) => post({ item: { ...t, done: !t.done, doneAt: undefined } });
  const move = (t: Todo, to: string) => post({ item: { ...t, due: to } });
  const del = (t: Todo) => { if (window.confirm(`ลบ "${t.text}" ?`)) void post({ delete: t.id }); };

  const g = useMemo(() => {
    const open = items.filter((t) => !t.done).sort((a, b) => (a.due + (a.time ?? "99")).localeCompare(b.due + (b.time ?? "99")));
    return {
      late: open.filter((t) => t.due < today),
      now: open.filter((t) => t.due === today),
      next: open.filter((t) => t.due > today),
      done: items.filter((t) => t.done).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? "")),
    };
  }, [items, today]);

  const Row = ({ t, tone }: { t: Todo; tone: "late" | "now" | "next" | "done" }) => {
    const overdueTime = tone === "now" && !!t.time && t.time <= hm;
    return (
      <div className={`flex items-start gap-3 rounded-xl border-2 bg-white p-3 ${tone === "late" || overdueTime ? "border-pink-300" : tone === "now" ? "border-amber-200" : tone === "done" ? "border-slate-100 opacity-70" : "border-sky-100"}`}>
        <input type="checkbox" checked={!!t.done} disabled={busy} onChange={() => toggle(t)} className="mt-0.5 h-6 w-6 shrink-0 accent-emerald-500" aria-label="เสร็จแล้ว" />
        <div className="min-w-0 flex-1">
          <div className={`font-bold ${t.done ? "text-slate-400 line-through" : "text-slate-800"}`}>{t.text}</div>
          {t.note && <div className="mt-0.5 whitespace-pre-wrap text-sm text-slate-500">{t.note}</div>}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <span className={`rounded-full px-2 py-0.5 font-bold ${tone === "late" ? "bg-pink-100 text-pink-700" : tone === "now" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{tone === "late" ? `ค้างจาก ${nice(t.due)}` : nice(t.due)}</span>
            {t.time && <span className={`rounded-full px-2 py-0.5 font-bold ${overdueTime ? "bg-pink-500 text-white" : "bg-violet-100 text-violet-700"}`}>⏰ {t.time}{overdueTime ? " ถึงเวลาแล้ว" : ""}</span>}
            {!t.done && today && (
              <>
                {t.due !== today && <button type="button" disabled={busy} onClick={() => move(t, today)} className="rounded-full bg-white px-2 py-0.5 font-semibold text-slate-600 ring-1 ring-slate-200">ย้ายมาวันนี้</button>}
                <button type="button" disabled={busy} onClick={() => move(t, addDays(today, 1))} className="rounded-full bg-white px-2 py-0.5 font-semibold text-slate-600 ring-1 ring-slate-200">เลื่อนไปพรุ่งนี้</button>
              </>
            )}
            <button type="button" disabled={busy} onClick={() => del(t)} className="ml-auto text-slate-400 underline">ลบ</button>
          </div>
        </div>
      </div>
    );
  };
  const Group = ({ title, list, tone, cls }: { title: string; list: Todo[]; tone: "late" | "now" | "next" | "done"; cls: string }) =>
    list.length === 0 ? null : (
      <section className="mt-5">
        <h2 className={`mb-2 text-sm font-extrabold ${cls}`}>{title} ({list.length})</h2>
        <div className="space-y-2">{list.map((t) => <Row key={t.id} t={t} tone={tone} />)}</div>
      </section>
    );

  return (
    <main className="mx-auto w-full max-w-2xl px-3 pb-24 pt-4 sm:px-6">
      <div className="mb-2 grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1 text-sm font-extrabold">
        {([["work", "🏢 งานออฟฟิศ (เห็นทั้งสองคน)"], ["me", "🌷 ส่วนตัว (เห็นคนเดียว)"]] as const).map(([b, label]) => (
          <button key={b} type="button" onClick={() => setBox(b)} aria-pressed={box === b} className={`rounded-xl px-2 py-2 ${box === b ? (b === "work" ? "bg-amber-400 text-white" : "bg-pink-500 text-white") : "text-slate-500"}`}>{label}</button>
        ))}
      </div>
      <div className="mb-3 grid grid-cols-5 gap-1 text-xs font-extrabold sm:text-sm">
        {([["todo", "📝 งานค้าง"], ["cal", "🗓 ปฏิทิน"], ["habit", "🔁 นิสัย"], ["note", "📒 โน้ต"], ["refl", "🧭 ทบทวน"]] as const).map(([t, label]) => (
          <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t} className={`rounded-xl px-1 py-2 ${tab === t ? "bg-violet-500 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{label}</button>
        ))}
      </div>
      {tab !== "todo" ? <Planner tab={tab} box={box} today={today} items={items} moments={box === "work" ? moments : []} onAddOn={(d) => { setDue(d); setTab("todo"); }} /> : (<>
      <div className="rounded-2xl bg-gradient-to-r from-amber-100 via-pink-100 to-violet-100 p-4">
        <h1 className="text-xl font-extrabold text-slate-800">📝 งานค้าง{box === "me" ? " · ส่วนตัว" : ""}</h1>
        <p className="text-sm text-slate-600">จดงานที่ต้องทำวันนี้ไว้ที่นี่ — ป้ายแดงบนเมนูจะเตือนทุกหน้าจนกว่าจะติ๊กเสร็จ</p>
        <div className="mt-3 space-y-2">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void add(); }} placeholder="ต้องทำอะไร เช่น อีเมลจองวันนัดติดสติกเกอร์วีซ่า" className="w-full rounded-xl border-2 border-white bg-white px-3 py-2 text-base font-semibold outline-none focus:border-pink-300" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="โน้ตเพิ่ม (ไม่ใส่ก็ได้) เช่น ชื่อลูกค้า อีเมลปลายทาง" className="w-full rounded-xl border-2 border-white bg-white px-3 py-2 text-sm outline-none focus:border-pink-300" />
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="rounded-xl border-2 border-white bg-white px-2 py-1.5 text-sm font-semibold" aria-label="วันที่ต้องทำ" />
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="rounded-xl border-2 border-white bg-white px-2 py-1.5 text-sm font-semibold" aria-label="เวลา (ไม่ใส่ก็ได้)" />
            {today && <button type="button" onClick={() => setDue(addDays(today, 1))} className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-600">พรุ่งนี้</button>}
            <button type="button" disabled={busy || !text.trim()} onClick={add} className="ml-auto rounded-xl bg-pink-500 px-5 py-2 text-sm font-extrabold text-white disabled:opacity-40">+ เพิ่มงาน</button>
          </div>
        </div>
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">ผิดพลาด: {err}</p>}
      {box === "work" && today && (() => {
        const tmr = addDays(today, 1), near = moments.filter((m) => m.day === today || m.day === tmr);
        if (!near.length) return null;
        return (
          <section className="mt-4 rounded-2xl border-2 border-sky-200 bg-sky-50 p-3">
            <h2 className="text-sm font-extrabold text-sky-800">⏰ เวลาสำคัญ — ต้องติดต่อเราได้</h2>
            <ul className="mt-1.5 space-y-1.5">
              {near.map((m) => {
                const passed = m.day === today && !!m.time && m.time <= hm;
                return (
                  <li key={`${m.day}|${m.time}|${m.flight}`} className={`flex items-start gap-2 rounded-xl bg-white p-2 text-sm ${passed ? "opacity-60" : ""}`}>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold ${m.day === today ? "bg-sky-600 text-white" : "bg-sky-100 text-sky-800"}`}>{m.day === today ? "วันนี้" : "พรุ่งนี้"} {m.time || "ยังไม่ใส่เวลา"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-bold text-slate-800">✈️ visa run เครื่องลงเชียงราย{m.flight ? ` · ${m.flight}` : ""} · {m.count} คน{passed ? " (ลงแล้ว)" : ""}</span>
                      {m.names.length > 0 && <span className="block break-words text-xs text-slate-500">{m.names.join(", ")}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })()}
      {today && g.late.length + g.now.length + g.next.length === 0 && <p className="mt-6 text-center text-sm text-slate-500">🎉 ไม่มีงานค้าง</p>}
      <Group title="⚠ ค้างจากวันก่อน" list={g.late} tone="late" cls="text-pink-600" />
      <Group title="📌 วันนี้" list={g.now} tone="now" cls="text-amber-700" />
      <Group title="🗓 วันถัดไป" list={g.next} tone="next" cls="text-sky-700" />
      {g.done.length > 0 && (
        <div className="mt-6">
          <button type="button" onClick={() => setShowDone(!showDone)} className="text-sm font-semibold text-slate-500 underline">{showDone ? "ซ่อน" : "ดู"}งานที่เสร็จแล้ว ({g.done.length})</button>
          {showDone && <div className="mt-2 space-y-2">{g.done.map((t) => <Row key={t.id} t={t} tone="done" />)}</div>}
        </div>
      )}
      </>)}
    </main>
  );
}
