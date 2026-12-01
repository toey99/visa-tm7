import { NextRequest, NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { generateTm7Pdf as generateBangkok, type Tm7FormData } from "@/lib/tm7-generator";
import { generateTm7PdfNonthaburi as generateNonthaburi } from "@/lib/tm7-generator-nonthaburi";
import { generateTm7Pdf as generateRayong } from "@/lib/rayong/tm7-generator";
import { OFFICES, DEFAULT_OFFICE, isOfficeId, needsEvisa, type OfficeId } from "@/lib/offices";
import { buildTm7Filename } from "@/lib/tm7-filename";

export const runtime = "nodejs";

/** TM.7 → the e-Visa (first sheet only) → TM.30. The e-Visa may be a PDF or a picture. */
async function withEvisa(tm7: Uint8Array, evisa: File, tm30?: Uint8Array): Promise<Uint8Array> {
  const out = await PDFDocument.load(tm7);
  const bytes = new Uint8Array(await evisa.arrayBuffer());
  if (evisa.type === "application/pdf") {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const [first] = await out.copyPages(src, [0]);
    out.addPage(first);
  } else {
    const img = evisa.type === "image/png" ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const W = 595.28, H = 841.89, M = 24;
    const k = Math.min((W - 2 * M) / img.width, (H - 2 * M) / img.height);
    const page = out.addPage([W, H]);
    page.drawImage(img, { x: (W - img.width * k) / 2, y: (H - img.height * k) / 2, width: img.width * k, height: img.height * k });
  }
  if (tm30 && tm30.byteLength > 0) {
    const src = await PDFDocument.load(tm30);
    for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
  }
  return out.save();
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();

    const payloadRaw = formData.get("payload");
    if (typeof payloadRaw !== "string") {
      return NextResponse.json(
        { error: "Missing form payload." },
        { status: 400 }
      );
    }
    const data = JSON.parse(payloadRaw) as Tm7FormData & { office?: string };
    const office: OfficeId = isOfficeId(data.office) ? data.office : DEFAULT_OFFICE;
    data.formLocation = OFFICES[office].formLocation;

    if (!data?.firstName || !data?.lastName || !data?.passportNo || !data?.nationality || !data?.title) {
      return NextResponse.json(
        { error: "Missing required fields: title, firstName, lastName, nationality, passportNo." },
        { status: 400 }
      );
    }

    const tm30 = formData.get("tm30");
    let tm30Bytes: Uint8Array | undefined;
    if (tm30 instanceof File && tm30.size > 0) {
      tm30Bytes = new Uint8Array(await tm30.arrayBuffer());
    }

    if (OFFICES[office].generator === "none") {
      return NextResponse.json({ error: `${OFFICES[office].label} ไม่ต้องทำ TM.7` }, { status: 400 });
    }
    // boards with an e-Visa: the form is made without the TM.30, then the e-Visa and the TM.30 follow in that order
    const ev = formData.get("evisa");
    const evisa = needsEvisa(office) && ev instanceof File && ev.size > 0 ? ev : null;
    const tm30ForForm = evisa ? undefined : tm30Bytes;
    let pdfBytes: Uint8Array;
    switch (OFFICES[office].generator) {
      case "nonthaburi":
        pdfBytes = await generateNonthaburi(data, tm30ForForm);
        break;
      case "rayong":
        pdfBytes = await generateRayong({ ...data, office: office === "CHIANG_SAEN" ? "CHIANG_SAEN" : "RAYONG" }, tm30ForForm);
        break;
      default:
        pdfBytes = await generateBangkok(data, tm30ForForm);
    }
    if (evisa) pdfBytes = await withEvisa(pdfBytes, evisa, tm30Bytes);
    const filename = buildTm7Filename(data.lastName, data.firstName);
    // Provide both a plain `filename` (for older/legacy agents) and an
    // RFC 5987 `filename*` so spaces and any non-ASCII survive on
    // Android/iOS browsers that would otherwise strip them.
    const asciiFallback = filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
    const encoded = encodeURIComponent(filename);

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "PDF generation failed";
    if (msg.includes("WinAnsi") || msg.includes("cannot encode")) {
      return NextResponse.json(
        { error: "Please ensure all fields contain only English characters." },
        { status: 400 }
      );
    }
    console.error("[TM7 API] Generation failed:", err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
