// GET /api/slips/file?path=slips/<BOOK>/img/YYYYMM/<messageId>.jpg → the slip picture (signed-in users only; the proxy gates this route)
import { NextRequest, NextResponse } from "next/server";
import { blobGetByPath, blobPut } from "@/lib/blob";
import { isLedgerBook } from "@/lib/ledger/types";
import { readSlipImage } from "@/lib/slips/ocr";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get("path") ?? "";
  if (!/^slips\/[A-Z][A-Z0-9_]*\/img\/\d{6}\/[A-Za-z0-9_-]+\.(?:jpg|png|webp)$/.test(path)) return NextResponse.json({ error: "bad path" }, { status: 400 });
  try {
    const r = await blobGetByPath(path);
    if (!r || !r.ok) return NextResponse.json({ error: "not found" }, { status: 404 });
    const type = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
    return new NextResponse(r.body, { status: 200, headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "read failed" }, { status: 500 });
  }
}

// POST /api/slips/file  form: book, file (JPEG, downscaled in the browser) → { path }
// A slip attached by hand to a ledger line, for books whose transfers do not come through a slip room.
export async function POST(req: NextRequest) {
  try {
    const fd = await req.formData();
    const book = String(fd.get("book") ?? "");
    const file = fd.get("file");
    if (!isLedgerBook(book)) return NextResponse.json({ error: "bad book" }, { status: 400 });
    if (!(file instanceof Blob) || !file.size) return NextResponse.json({ error: "no file" }, { status: 400 });
    if (file.size > 3 * 1024 * 1024) return NextResponse.json({ error: "รูปใหญ่เกินไป" }, { status: 400 });
    const now = new Date(Date.now() + 7 * 3600 * 1000).toISOString();
    const path = `slips/${book}/img/${now.slice(0, 4)}${now.slice(5, 7)}/m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}.jpg`;
    const bytes = await file.arrayBuffer();
    await blobPut(path, bytes, "image/jpeg");
    // which bank received it (for the transfer statistics) — a convenience: the slip is kept even when the read fails
    let bank = "";
    try { bank = (await readSlipImage(bytes, "image/jpeg")).toBank; } catch { /* leave it unknown */ }
    return NextResponse.json({ path, bank });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "upload failed" }, { status: 500 });
  }
}
