// POST /api/day/quick-add  { date: "DD/MM/YYYY", office, id?, fields, files?, force? }
// One new person onto a day board, from the phone-friendly single form — the same
// write path the board itself uses, so the case is in the summary and the accounts at once.
import { NextRequest, NextResponse } from "next/server";
import { boardFolder, loadManifest, readRecords, safeId, saveToBoard, type PersonRec } from "@/lib/day-server";
import { isOfficeId } from "@/lib/offices";
import { EMPTY_FIELDS } from "@/lib/today/types";

export const runtime = "nodejs";

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const FILE_KINDS = new Set(["passport", "stamp", "tm30", "selfie", "other"]);

export async function POST(req: NextRequest) {
  try {
    const b = (await req.json()) as { date?: string; office?: string; id?: string; fields?: Record<string, unknown>; files?: Record<string, unknown>[]; force?: boolean };
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(b.date ?? "");
    if (!m) return NextResponse.json({ error: "วันที่ไม่ถูกต้อง (DD/MM/YYYY)" }, { status: 400 });
    if (!isOfficeId(b.office ?? "")) return NextResponse.json({ error: "ไม่รู้จักด่าน" }, { status: 400 });
    const day = `${m[1]}${m[2]}${m[3]}`, office = b.office as string;
    const src = b.fields ?? {};
    if (!str(src.lastName) && !str(src.firstName) && !str(src.passportNo)) return NextResponse.json({ error: "ยังไม่มีชื่อหรือเลขพาสปอร์ต" }, { status: 400 });

    const folder = boardFolder("days", day, office);
    const man = await loadManifest("days", day, office, folder);
    const existing = man ? await readRecords(folder, Object.keys(man.entries)) : [];

    // the same passport already on this board → say so instead of making a second card
    const pp = str(src.passportNo).toUpperCase().replace(/\s+/g, "");
    const dup = pp ? existing.find((p) => !p.cancelled && str((p.fields ?? {}).passportNo).toUpperCase().replace(/\s+/g, "") === pp) : undefined;
    if (dup && !b.force) return NextResponse.json({ duplicate: true, order: dup.order, name: `${str((dup.fields ?? {}).lastName)} ${str((dup.fields ?? {}).firstName)}`.trim() });

    // only fields a board person really has, as strings/booleans — nothing else is written
    const fields: Record<string, unknown> = { ...EMPTY_FIELDS };
    for (const k of Object.keys(EMPTY_FIELDS)) {
      const v = src[k];
      if (typeof v === "boolean") fields[k] = v;
      else if (typeof v === "string") fields[k] = v.trim().slice(0, 300);
    }
    for (const k of ["vip", "vipPay"]) if (src[k] !== undefined) fields[k] = k === "vip" ? !!src[k] : str(src[k], 20);

    const id = safeId(b.id) ?? `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const files = (b.files ?? []).filter((f) => FILE_KINDS.has(str(f.kind)) && new RegExp(`^days/${day}/${office}/${id}/[A-Za-z0-9_.-]+$`).test(str(f.path, 300))).slice(0, 6)
      .map((f) => ({ id: str(f.id, 60) || `f${Math.random().toString(36).slice(2, 9)}`, kind: str(f.kind), name: str(f.name, 120) || "photo.jpg", mime: str(f.mime, 60) || "image/jpeg", status: "done", path: str(f.path, 300) }));
    const order = existing.reduce((mx, p) => Math.max(mx, Number(p.order) || 0), 0) + 1;
    const rec: PersonRec = { id, order, fields, files, createdAt: Date.now() };
    const res = await saveToBoard("days", day, office, folder, { v: 2, people: [rec], revive: true });
    if (res.rejected.includes(id)) return NextResponse.json({ error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" }, { status: 409 });
    return NextResponse.json({ ok: true, id, order, total: existing.filter((p) => !p.cancelled).length + 1 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "quick-add failed" }, { status: 500 });
  }
}
