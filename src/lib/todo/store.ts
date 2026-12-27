// =============================================================
// 📝 งานค้าง — the things that must not be forgotten today
// =============================================================
// One short list for the office (both logins see the same). A task has a day,
// optionally a time, and is either waiting or done. Kept in one small file;
// done tasks are dropped after 30 days.
import { blobGetJson, blobPut } from "@/lib/blob";

export type Todo = { id: string; text: string; due: string; time?: string; note?: string; done?: boolean; doneAt?: string; createdAt: string };
type TodoFile = { items: Todo[]; savedAt: string };
/** Two boxes: "work" is the office's shared list; "me" is one login's own, kept apart per account. */
export type Box = "work" | "me";
export const WORK_DIR = "todo";
export const meDir = (email: string) => `todo/me-${email.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`;
const pathOf = (dir: string) => `${dir}/list.json`;
const KEEP_DONE_DAYS = 30, MAX = 500;

export const bkkDay = (d = new Date()) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
export const bkkTime = (d = new Date()) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(11, 16);

export async function listTodos(dir = WORK_DIR): Promise<Todo[]> {
  return (await blobGetJson<TodoFile>(pathOf(dir)))?.items ?? [];
}
async function write(items: Todo[], dir: string) {
  const cut = new Date(Date.now() - KEEP_DONE_DAYS * 86400_000).toISOString();
  const kept = items.filter((t) => !t.done || (t.doneAt ?? t.createdAt) > cut).slice(0, MAX);
  await blobPut(pathOf(dir), JSON.stringify({ items: kept, savedAt: new Date().toISOString() } satisfies TodoFile), "application/json");
}
export async function saveTodo(t: Todo, dir = WORK_DIR): Promise<Todo> {
  const items = await listTodos(dir);
  const i = items.findIndex((x) => x.id === t.id);
  if (i >= 0) items[i] = { ...items[i], ...t }; else items.unshift(t);
  await write(items, dir);
  return i >= 0 ? items[i] : t;
}
export async function removeTodo(id: string, dir = WORK_DIR): Promise<void> {
  const items = await listTodos(dir);
  const left = items.filter((x) => x.id !== id);
  if (left.length !== items.length) await write(left, dir);
}
/** Waiting tasks due today or earlier — what the header pill counts. */
export function pendingNow(items: Todo[], today = bkkDay()): { due: number; late: number } {
  const open = items.filter((t) => !t.done && t.due <= today);
  const now = bkkTime();
  return { due: open.length, late: open.filter((t) => t.due < today || (!!t.time && t.time <= now)).length };
}
