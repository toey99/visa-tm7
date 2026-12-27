// =============================================================
// 📒 สมุดจัดชีวิต — habits, notes and the daily look-back that sit beside งานค้าง
// =============================================================
// One small file per box (same boxes as the task list: the office's shared one, and one per
// login). The calendar tab needs nothing here — it is drawn from the task list's dates.
import { blobGetJson, blobPut } from "@/lib/blob";

export type Habit = { id: string; name: string; done: Record<string, true>; createdAt: string };
export type Note = { id: string; title: string; body: string; updatedAt: string };
export type Refl = { mood?: number; good?: string; better?: string; next?: string; updatedAt: string };
export type Planner = { habits: Habit[]; notes: Note[]; refl: Record<string, Refl> };
type PlannerFile = Planner & { savedAt: string };

const KEEP_DAYS = 400, MAX_HABITS = 40, MAX_NOTES = 300;
const pathOf = (dir: string) => `${dir}/planner.json`;
const empty = (): Planner => ({ habits: [], notes: [], refl: {} });

export async function readPlanner(dir: string): Promise<Planner> {
  const f = await blobGetJson<PlannerFile>(pathOf(dir));
  return f ? { habits: f.habits ?? [], notes: f.notes ?? [], refl: f.refl ?? {} } : empty();
}
/** Read → change → write. `fn` edits the planner in place. */
export async function changePlanner(dir: string, fn: (p: Planner) => void): Promise<Planner> {
  const p = await readPlanner(dir);
  fn(p);
  const cut = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
  p.habits = p.habits.slice(0, MAX_HABITS).map((h) => ({ ...h, done: Object.fromEntries(Object.entries(h.done ?? {}).filter(([d]) => d >= cut)) as Record<string, true> }));
  p.notes = p.notes.slice(0, MAX_NOTES);
  p.refl = Object.fromEntries(Object.entries(p.refl).filter(([d]) => d >= cut));
  await blobPut(pathOf(dir), JSON.stringify({ ...p, savedAt: new Date().toISOString() } satisfies PlannerFile), "application/json");
  return p;
}
