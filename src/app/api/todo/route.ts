// GET  /api/todo                 → { items, today }
// GET  /api/todo?count=1         → { due, late }         (header pill)
// POST /api/todo { item }        → add / change one task
// POST /api/todo { delete: id }  → remove
import { NextRequest, NextResponse } from "next/server";
import { bkkDay, listTodos, pendingNow, removeTodo, saveTodo, type Todo } from "@/lib/todo/store";

export const runtime = "nodejs";
const s = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(req: NextRequest) {
  try {
    const items = await listTodos();
    if (req.nextUrl.searchParams.get("count")) return NextResponse.json(pendingNow(items), noStore);
    return NextResponse.json({ items, today: bkkDay() }, noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "todo failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { item?: Partial<Todo>; delete?: string };
    if (body.delete) { await removeTodo(s(body.delete, 60)); return NextResponse.json({ ok: true }); }
    const it = body.item;
    if (!it || !s(it.text)) return NextResponse.json({ error: "ต้องมีข้อความงาน" }, { status: 400 });
    const due = /^\d{4}-\d{2}-\d{2}$/.test(s(it.due, 10)) ? s(it.due, 10) : bkkDay();
    const time = /^\d{2}:\d{2}$/.test(s(it.time, 5)) ? s(it.time, 5) : undefined;
    const done = !!it.done;
    const item: Todo = {
      id: s(it.id, 60) || `t-${Date.now().toString(36)}`, text: s(it.text), due, time, note: s(it.note, 500) || undefined,
      done, doneAt: done ? (s(it.doneAt, 40) || new Date().toISOString()) : undefined, createdAt: s(it.createdAt, 40) || new Date().toISOString(),
    };
    return NextResponse.json({ item: await saveTodo(item) }, noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "todo failed" }, { status: 500 });
  }
}
