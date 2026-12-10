// PUT /api/slips/accounts { accounts: [{ id, label, bank, numbers }] } → the owner's own receiving accounts,
// used to tell which account each transfer slip was paid into (see /slips/stats). Read back through /api/slips/stats.
// Signed-in users only — the proxy gates this route.
import { NextRequest, NextResponse } from "next/server";
import { blobPut } from "@/lib/blob";
import { RECEIVE_BANKS, type ReceiveAccount } from "@/lib/slips/types";

export const runtime = "nodejs";

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as { accounts?: Partial<ReceiveAccount>[] };
    const accounts: ReceiveAccount[] = (Array.isArray(body.accounts) ? body.accounts : []).slice(0, 20).map((a, i) => ({
      id: typeof a.id === "string" && /^[a-z0-9]{1,20}$/.test(a.id) ? a.id : `a${i}${Date.now().toString(36)}`,
      label: String(a.label ?? "").trim().slice(0, 40),
      bank: typeof a.bank === "string" && a.bank in RECEIVE_BANKS ? a.bank : "OTHER",
      numbers: (Array.isArray(a.numbers) ? a.numbers : []).map((n) => String(n).replace(/\D/g, "")).filter((n) => n.length >= 8 && n.length <= 16).slice(0, 6),
    })).filter((a) => a.label && a.numbers.length);
    await blobPut("slips/accounts.json", JSON.stringify({ accounts, updatedAt: new Date().toISOString() }), "application/json");
    return NextResponse.json({ ok: true, accounts }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
