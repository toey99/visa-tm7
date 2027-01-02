// Google Drive for the monthly backup. The owner connects her Google account once on /backup
// (scope drive.file: this app sees only the folder and files it creates itself); the refresh token
// stays in the private store, never in the browser. From then on the nightly cron puts last
// month's workbook in  TM7 สำรองข้อมูล / <year> /  and /backup can send any month on demand.
// Uses the same Google OAuth client as the site's sign-in (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET).
import { blobDeleteByPath, blobGetJson, blobPut } from "@/lib/blob";
import { collectMonth } from "./data";
import { DRIVE_ROOT, backupFileName, backupSheets } from "./sheets";
import { buildXlsxServer } from "./xlsx";

const TOKEN = "backup/google.json";
const STATE = "backup/state.json";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const FOLDER_MIME = "application/vnd.google-apps.folder";
type Saved = { refresh: string; email: string; at: string; error?: string };
type State = { months: Record<string, string>; drive?: Record<string, string> };

const clientId = () => process.env.AUTH_GOOGLE_ID || process.env.GOOGLE_CLIENT_ID || "";
const clientSecret = () => process.env.AUTH_GOOGLE_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
export const driveConfigured = () => !!(clientId() && clientSecret());

export async function driveStatus(): Promise<{ configured: boolean; connected: boolean; email: string; at: string; error: string }> {
  const t = await blobGetJson<Saved>(TOKEN).catch(() => null);
  return { configured: driveConfigured(), connected: !!t?.refresh, email: t?.email ?? "", at: t?.at ?? "", error: t?.error ?? "" };
}

export function driveAuthUrl(redirectUri: string, state: string): string {
  const q = new URLSearchParams({ client_id: clientId(), redirect_uri: redirectUri, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "false", state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function tokenCall(params: Record<string, string>): Promise<{ access_token?: string; refresh_token?: string; error?: string; error_description?: string }> {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }) });
  return (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
}

/** Finish the consent: swap the code for a refresh token and keep it. */
export async function driveConnect(code: string, redirectUri: string): Promise<string> {
  const t = await tokenCall({ code, redirect_uri: redirectUri, grant_type: "authorization_code" });
  if (!t.refresh_token || !t.access_token) throw new Error(t.error_description || t.error || "Google ไม่ได้ส่งสิทธิ์ถาวรกลับมา");
  let email = "";
  try { const a = (await (await fetch("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)", { headers: { Authorization: `Bearer ${t.access_token}` } })).json()) as { user?: { emailAddress?: string } }; email = a.user?.emailAddress ?? ""; } catch { /* the address is only for display */ }
  await blobPut(TOKEN, JSON.stringify({ refresh: t.refresh_token, email, at: new Date().toISOString() } satisfies Saved), "application/json");
  return email;
}

export async function driveDisconnect(): Promise<void> {
  const t = await blobGetJson<Saved>(TOKEN).catch(() => null);
  if (t?.refresh) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t.refresh }) }).catch(() => undefined);
  await blobDeleteByPath([TOKEN]);
}

async function accessToken(): Promise<string> {
  const saved = await blobGetJson<Saved>(TOKEN);
  if (!saved?.refresh) throw new Error("ยังไม่ได้เชื่อม Google Drive");
  const t = await tokenCall({ refresh_token: saved.refresh, grant_type: "refresh_token" });
  if (!t.access_token) {
    const msg = t.error === "invalid_grant" ? "สิทธิ์ Google Drive หมดอายุหรือถูกยกเลิก — กดเชื่อมใหม่อีกครั้ง" : t.error_description || t.error || "ขอสิทธิ์จาก Google ไม่สำเร็จ";
    await blobPut(TOKEN, JSON.stringify({ ...saved, error: msg }), "application/json").catch(() => undefined);
    throw new Error(msg);
  }
  if (saved.error) await blobPut(TOKEN, JSON.stringify({ ...saved, error: "" }), "application/json").catch(() => undefined);
  return t.access_token;
}

async function api<T>(token: string, url: string, init?: { method?: string; headers?: Record<string, string>; body?: BodyInit }): Promise<T> {
  const r = await fetch(url, { method: init?.method, body: init?.body, headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) } });
  const j = (await r.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!r.ok) throw new Error(`Google Drive: ${j.error?.message || `HTTP ${r.status}`}`);
  return j;
}
const qEsc = (v: string) => v.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
async function findIn(token: string, parent: string, name: string, folder: boolean): Promise<string> {
  const q = `name = '${qEsc(name)}' and '${parent}' in parents and trashed = false and mimeType ${folder ? "=" : "!="} '${FOLDER_MIME}'`;
  const j = await api<{ files?: { id: string }[] }>(token, `https://www.googleapis.com/drive/v3/files?${new URLSearchParams({ q, fields: "files(id)", pageSize: "1", spaces: "drive" })}`);
  return j.files?.[0]?.id ?? "";
}
async function ensureFolder(token: string, parent: string, name: string): Promise<string> {
  const have = await findIn(token, parent, name, true);
  if (have) return have;
  const j = await api<{ id: string }>(token, "https://www.googleapis.com/drive/v3/files?fields=id", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }) });
  return j.id;
}

/** Build one month's workbook and put it in Drive (same name again = the file is replaced, not doubled). */
export async function driveBackupMonth(month: string): Promise<{ month: string; customers: number; days: number; lines: number; jobs: number; link: string }> {
  const token = await accessToken();
  const d = await collectMonth(month);
  const bytes = buildXlsxServer(backupSheets(d));
  const root = await ensureFolder(token, "root", DRIVE_ROOT);
  const year = await ensureFolder(token, root, month.slice(0, 4));
  const name = backupFileName(month);
  const existing = await findIn(token, year, name, false);
  const boundary = `tm7-${Date.now().toString(36)}`;
  const meta = existing ? { name } : { name, parents: [year] };
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${XLSX_MIME}\r\n\r\n`, "utf8"),
    bytes, Buffer.from(`\r\n--${boundary}--`, "utf8"),
  ]);
  const url = `https://www.googleapis.com/upload/drive/v3/files${existing ? `/${existing}` : ""}?uploadType=multipart&fields=id,webViewLink`;
  const f = await api<{ id: string; webViewLink?: string }>(token, url, { method: existing ? "PATCH" : "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: body as unknown as BodyInit });
  const state = (await blobGetJson<State>(STATE)) ?? { months: {} };
  state.drive = { ...(state.drive ?? {}), [month]: new Date().toISOString() };
  await blobPut(STATE, JSON.stringify(state), "application/json");
  return { month, customers: d.customers.length, days: d.boardDays.length, lines: d.ledgerLines.length, jobs: d.jobs.length, link: f.webViewLink ?? "" };
}

/** Nightly: on the 1st–7th send last month once; on the 7th send it again so late edits are in the kept file. */
export async function driveNightly(): Promise<string> {
  const st = await driveStatus();
  if (!st.configured || !st.connected) return "";
  const now = new Date(Date.now() + 7 * 3600 * 1000), dom = now.getUTCDate();
  if (dom > 7) return "";
  const p = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const month = `${p.getUTCFullYear()}-${String(p.getUTCMonth() + 1).padStart(2, "0")}`;
  const state = (await blobGetJson<State>(STATE)) ?? { months: {} };
  if (state.drive?.[month] && dom !== 7) return "";
  await driveBackupMonth(month);
  return month;
}
