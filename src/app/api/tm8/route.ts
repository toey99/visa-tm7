// POST /api/tm8  JSON Tm8Data → filled TM.8 (re-entry permit) PDF
import { NextRequest, NextResponse } from "next/server";
import { generateTm8Pdf, type Tm8Data } from "@/lib/tm8/generator";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const data = (await req.json()) as Tm8Data;
    if (!data.firstName || !data.lastName || !data.passportNo || !data.nationality) return NextResponse.json({ error: "ต้องมี ชื่อ นามสกุล เลขพาสปอร์ต สัญชาติ" }, { status: 400 });
    const bytes = await generateTm8Pdf(data);
    const name = `TM8_${(data.lastName + "_" + data.firstName).replace(/[^A-Za-z0-9_-]+/g, "_").toUpperCase()}.pdf`;
    return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "TM.8 failed" }, { status: 500 });
  }
}
