// POST /api/transfer  (JSON TransferData) → the filled ย้ายเล่ม form as application/pdf
// kind "lost" = Lost or stolen passport form · kind "cancel" = Transfer stamp to new passport form
import { NextRequest, NextResponse } from "next/server";
import { generateTransferPdf, type TransferData } from "@/lib/transfer/generator";

export const runtime = "nodejs";
const s = (v: unknown, max = 120) => String(v ?? "").trim().slice(0, max);
const iso = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : "");

export async function POST(req: NextRequest) {
  try {
    const b = (await req.json()) as Record<string, unknown>;
    if (b.kind !== "lost" && b.kind !== "cancel") return NextResponse.json({ error: "kind ต้องเป็น lost หรือ cancel" }, { status: 400 });
    const data: TransferData = {
      kind: b.kind, date: iso(b.date) || new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10), writtenAt: s(b.writtenAt, 30),
      title: s(b.title, 6), firstName: s(b.firstName), lastName: s(b.lastName), nationality: s(b.nationality, 40), dateOfBirth: iso(b.dateOfBirth),
      passportNo: s(b.passportNo, 20), passportIssuedAt: s(b.passportIssuedAt, 40), passportIssueDate: iso(b.passportIssueDate), passportExpiryDate: iso(b.passportExpiryDate),
      oldPassportNo: s(b.oldPassportNo, 20), oldPassportIssuedAt: s(b.oldPassportIssuedAt, 40), oldPassportIssueDate: iso(b.oldPassportIssueDate), oldPassportExpiryDate: iso(b.oldPassportExpiryDate),
      reason: s(b.reason, 160),
      arrivalDate: iso(b.arrivalDate), arrivedBy: s(b.arrivedBy, 30), portOfArrival: s(b.portOfArrival, 40), flightNo: s(b.flightNo, 12), lastPort: s(b.lastPort, 60), visaType: s(b.visaType, 20),
    };
    if (!data.lastName && !data.firstName) return NextResponse.json({ error: "ยังไม่มีชื่อบนการ์ด" }, { status: 400 });
    const pdf = await generateTransferPdf(data);
    return new NextResponse(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="transfer-${data.kind}.pdf"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "transfer form failed" }, { status: 500 });
  }
}
