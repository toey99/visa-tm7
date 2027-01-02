// The public address this request came in on — the Google redirect URI must match it exactly.
import type { NextRequest } from "next/server";

export function siteOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0] || (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
export const redirectUri = (req: NextRequest) => `${siteOrigin(req)}/api/backup/google/callback`;
