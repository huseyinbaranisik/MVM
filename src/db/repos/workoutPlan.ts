// Antrenman ekranının ihtiyaç duyduğu plan ve "önceki değerler"; son hali telefonda durur ki antrenman internetsiz de açılsın.
import { PLANS_KEY, withTimeout } from '@/db/offline';
import { getDayItems } from '@/db/repos/schedule';
import { getPreviousSets, localPreviousSets, type SessionSet } from '@/db/repos/sessions';
import { getTemplateExercises, type TemplateExercise } from '@/db/repos/templates';
import { addDays, today, weekday } from '@/services/dates';

export interface WorkoutPlan { plan: TemplateExercise[]; prev: Record<string, SessionSet[]> }

const WAIT = 4000; // zayıf bağlantıda bundan uzun beklemeden telefondaki plan açılır
const WARMED_KEY = 'mvm.plansWarmed';

function storedPlans(): Record<string, WorkoutPlan> {
  try { return JSON.parse(globalThis.localStorage?.getItem(PLANS_KEY) ?? '{}'); } catch { return {}; }
}

async function fetchPlan(templateId: number): Promise<WorkoutPlan> {
  const plan = await getTemplateExercises(templateId);
  const ids = [...new Set(plan.map((x) => x.exercise_id))];
  const prev = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await getPreviousSets(id)] as const)));
  const fresh = { plan, prev };
  globalThis.localStorage?.setItem(PLANS_KEY, JSON.stringify({ ...storedPlans(), [templateId]: fresh }));
  return fresh;
}

/** Plan; bağlantı yoksa ya da yavaşsa telefondaki son hali. Henüz gönderilmemiş antrenmanlar "önceki değerler"e katılır. */
export async function getWorkoutPlan(templateId: number): Promise<WorkoutPlan> {
  const stored = storedPlans()[templateId];
  const fresh = fetchPlan(templateId);
  const p = stored ? await withTimeout(fresh, WAIT).catch(() => stored) : await fresh;
  return { plan: p.plan, prev: Object.fromEntries(Object.entries(p.prev).map(([id, sets]) => [id, localPreviousSets(id) ?? sets])) };
}

/** Günde bir kez bugünün ve yarının antrenman planlarını telefona indirir. */
export async function warmWorkoutPlans() {
  const day = today();
  if (globalThis.localStorage?.getItem(WARMED_KEY) === day) return;
  const items = (await Promise.all([day, addDays(day, 1)].map((d) => getDayItems(weekday(d))))).flat();
  for (const id of new Set(items.flatMap((i) => i.templateId ?? []))) await fetchPlan(id);
  globalThis.localStorage?.setItem(WARMED_KEY, day);
}
