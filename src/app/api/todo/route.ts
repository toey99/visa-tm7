// GET  /api/todo[?box=me]        → { items, today }      (box "me" = the signed-in account's own list)
// GET  /api/todo?count=1         → { due, late, flight? } (header pill: office list + own list, and today's next visa-run landing)
// POST /api/todo { item }        → add / change one task
// POST /api/todo { delete: id }  → remove
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { bkkDay, bkkTime, listTodos, meDir, pendingNow, removeTodo, saveTodo, WORK_DIR, type Todo } from "@/lib/todo/store";
import { landingNow, runMoments } from "@/lib/todo/moments";

export const runtime = "nodejs";
const s = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const noStore = { headers: { "Cache-Control": "no-store" } };

const myEmail = async () => (await auth())?.user?.email ?? "";
async function dirFor(box: unknown): Promise<string> {
  if (box !== "me") return WORK_DIR;
  const email = await myEmail();
  if (!email) throw new Error("ต้องเข้าสู่ระบบก่อนจึงจะใช้รายการส่วนตัวได้");
  return meDir(email);
}

export async function GET(req: NextRequest) {
  try {
    if (req.nextUrl.searchParams.get("count")) {
      const email = await myEmail();
      const [work, mine] = await Promise.all([listTodos(), email ? listTodos(meDir(email)) : Promise.resolve([])]);
      // the landing is an extra: if the run boards cannot be read, the task count still shows
      const flight = await runMoments(1).then((r) => landingNow(r.moments, r.today, bkkTime())).catch(() => undefined);
      return NextResponse.json({ ...pendingNow([...work, ...mine]), flight }, noStore);
    }
    const items = await listTodos(await dirFor(req.nextUrl.searchParams.get("box")));
    return NextResponse.json({ items, today: bkkDay() }, noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "todo failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { item?: Partial<Todo>; delete?: string; box?: string };
    const dir = await dirFor(body.box);
    if (body.delete) { await removeTodo(s(body.delete, 60), dir); return NextResponse.json({ ok: true }); }
    const it = body.item;
    if (!it || !s(it.text)) return NextResponse.json({ error: "ต้องมีข้อความงาน" }, { status: 400 });
    const due = /^\d{4}-\d{2}-\d{2}$/.test(s(it.due, 10)) ? s(it.due, 10) : bkkDay();
    const time = /^\d{2}:\d{2}$/.test(s(it.time, 5)) ? s(it.time, 5) : undefined;
    const done = !!it.done;
    const item: Todo = {
      id: s(it.id, 60) || `t-${Date.now().toString(36)}`, text: s(it.text), due, time, note: s(it.note, 500) || undefined,
      done, doneAt: done ? (s(it.doneAt, 40) || new Date().toISOString()) : undefined, createdAt: s(it.createdAt, 40) || new Date().toISOString(),
    };
    return NextResponse.json({ item: await saveTodo(item, dir) }, noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "todo failed" }, { status: 500 });
  }
}
