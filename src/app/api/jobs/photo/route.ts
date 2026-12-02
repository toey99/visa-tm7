// GET    /api/jobs/photo?id=…   → the customer's face for a long-stay job (JPEG)
// POST   /api/jobs/photo?id=…   body = small JPEG (downscaled in the browser)
// DELETE /api/jobs/photo?id=…
// Kept outside days/ and run/, so the weekly clean-up never touches it.
import { NextRequest, NextResponse } from "next/server";
import { blobDeleteByPath, blobGetByPath, blobPut } from "@/lib/blob";

export const runtime = "nodejs";
const pathOf = (id: string) => `jobphoto/${id}.jpg`;
const idOf = (req: NextRequest) => { const id = req.nextUrl.searchParams.get("id") ?? ""; return /^[a-z0-9]{1,24}$/i.test(id) ? id : ""; };

export async function GET(req: NextRequest) {
  const id = idOf(req);
  if (!id) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const r = await blobGetByPath(pathOf(id), true);
  if (!r || !r.ok) return new NextResponse(null, { status: 404 });
  // the page adds ?v=<photoAt>, so a new upload gets a new URL
  return new NextResponse(await r.arrayBuffer(), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });
}

export async function POST(req: NextRequest) {
  try {
    const id = idOf(req);
    if (!id) return NextResponse.json({ error: "bad id" }, { status: 400 });
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 600 * 1024) return NextResponse.json({ error: "รูปใหญ่เกินไป" }, { status: 400 });
    await blobPut(pathOf(id), buf, "image/jpeg");
    return NextResponse.json({ ok: true, photoAt: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "photo failed" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const id = idOf(req);
  if (!id) return NextResponse.json({ error: "bad id" }, { status: 400 });
  try { await blobDeleteByPath([pathOf(id)]); } catch { /* nothing to delete */ }
  return NextResponse.json({ ok: true });
}
