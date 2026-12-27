// GET  /api/todo/planner[?box=me]                         → { planner }
// POST /api/todo/planner { box?, habit: { id?, name } }   → add / rename a habit
// POST /api/todo/planner { box?, tick: { id, day, on } }  → tick / untick a habit for one day
// POST /api/todo/planner { box?, note: { id?, title, body } }
// POST /api/todo/planner { box?, refl: { day, mood?, good?, better?, next? } }
// POST /api/todo/planner { box?, delete: { kind: "habit" | "note", id } }
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { meDir, WORK_DIR } from "@/lib/todo/store";
import { changePlanner, readPlanner } from "@/lib/todo/planner";

export const runtime = "nodejs";
const s = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const isDay = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ""));
const noStore = { headers: { "Cache-Control": "no-store" } };
const newId = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

async function dirFor(box: unknown): Promise<string> {
  if (box !== "me") return WORK_DIR;
  const email = (await auth())?.user?.email;
  if (!email) throw new Error("ต้องเข้าสู่ระบบก่อนจึงจะใช้สมุดส่วนตัวได้");
  return meDir(email);
}
const fail = (e: unknown, status = 500) => NextResponse.json({ error: e instanceof Error ? e.message : "planner failed" }, { status });

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json({ planner: await readPlanner(await dirFor(req.nextUrl.searchParams.get("box"))) }, noStore);
  } catch (e) { return fail(e); }
}

type Body = {
  box?: string;
  habit?: { id?: string; name?: string };
  tick?: { id?: string; day?: string; on?: boolean };
  note?: { id?: string; title?: string; body?: string };
  refl?: { day?: string; mood?: number; good?: string; better?: string; next?: string };
  delete?: { kind?: string; id?: string };
};

export async function POST(req: NextRequest) {
  try {
    const b = (await req.json()) as Body;
    const dir = await dirFor(b.box);
    const now = new Date().toISOString();
    if (b.habit && !s(b.habit.name)) return fail(new Error("ต้องมีชื่อนิสัย"), 400);
    if (b.tick && !isDay(b.tick.day)) return fail(new Error("วันที่ไม่ถูกต้อง"), 400);
    if (b.refl && !isDay(b.refl.day)) return fail(new Error("วันที่ไม่ถูกต้อง"), 400);
    if (b.note && !s(b.note.title) && !s(b.note.body, 10)) return fail(new Error("โน้ตยังว่างอยู่"), 400);
    const planner = await changePlanner(dir, (p) => {
      if (b.habit) {
        const name = s(b.habit.name, 80), h = p.habits.find((x) => x.id === b.habit!.id);
        if (h) h.name = name; else p.habits.push({ id: newId("h"), name, done: {}, createdAt: now });
      }
      if (b.tick) {
        const h = p.habits.find((x) => x.id === b.tick!.id), day = String(b.tick.day);
        if (h) { if (b.tick.on) h.done[day] = true; else delete h.done[day]; }
      }
      if (b.note) {
        const body = s(b.note.body, 8000), title = s(b.note.title, 120) || body.split("\n")[0].slice(0, 60);
        const n = p.notes.find((x) => x.id === b.note!.id);
        if (n) { n.title = title; n.body = body; n.updatedAt = now; p.notes = [n, ...p.notes.filter((x) => x !== n)]; }
        else p.notes.unshift({ id: newId("n"), title, body, updatedAt: now });
      }
      if (b.refl) {
        const mood = Number(b.refl.mood);
        const r = { mood: mood >= 1 && mood <= 5 ? Math.round(mood) : undefined, good: s(b.refl.good, 2000) || undefined, better: s(b.refl.better, 2000) || undefined, next: s(b.refl.next, 2000) || undefined, updatedAt: now };
        if (r.mood || r.good || r.better || r.next) p.refl[String(b.refl.day)] = r; else delete p.refl[String(b.refl.day)];
      }
      if (b.delete?.kind === "habit") p.habits = p.habits.filter((x) => x.id !== b.delete!.id);
      if (b.delete?.kind === "note") p.notes = p.notes.filter((x) => x.id !== b.delete!.id);
    });
    return NextResponse.json({ planner }, noStore);
  } catch (e) { return fail(e); }
}
