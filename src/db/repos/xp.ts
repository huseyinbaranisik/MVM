import { must, supabase } from '@/db/supabase';
import { dailyXp, levelFromXp, totalXp, type StreakDayStatus, type XpSources } from '@/services/xp';

/** XP'yi etkileyen tablolar (useDb ve seviye kontrolü için). */
export const XP_TABLES = ['session_sets', 'workout_sessions', 'habit_logs', 'daily_trackers', 'tracker_settings', 'streak_days'] as const;

export async function getXpSources(): Promise<XpSources> {
  const [workouts, sets, habits, trackers, goals, streak] = await Promise.all([
    supabase.from('workout_sessions').select('id', { count: 'exact', head: true }).eq('status', 'done'),
    supabase.from('session_sets').select('id, workout_sessions!inner(status)', { count: 'exact', head: true }).eq('workout_sessions.status', 'done'),
    supabase.from('habit_logs').select('date', { count: 'exact', head: true }),
    supabase.from('daily_trackers').select('type, value').in('type', ['water', 'steps']),
    supabase.from('tracker_settings').select('type, goal').in('type', ['water', 'steps']),
    supabase.from('streak_days').select('status').order('date'),
  ]);
  if (workouts.error) throw workouts.error;
  if (sets.error) throw sets.error;
  if (habits.error) throw habits.error;
  // shortcut: bugünkü hedef geçmiş günlere de uygulanır; hedef geçmişi tutulursa günün hedefiyle karşılaştır
  const goal = new Map(must(goals).map((g) => [g.type as string, g.goal as number]));
  const met = (type: string) => must(trackers).filter((t) => t.type === type && t.value >= (goal.get(type) ?? Infinity)).length;
  return {
    workouts: workouts.count ?? 0,
    sets: sets.count ?? 0,
    habitLogs: habits.count ?? 0,
    waterDays: met('water'),
    stepDays: met('steps'),
    streak: must(streak).map((s) => s.status as StreakDayStatus),
  };
}

export async function getLevel() {
  return levelFromXp(totalXp(await getXpSources()));
}

/** Gün başına kazanılan XP (istatistikteki birikim grafiği için); getXpSources ile aynı kuralları gün gün uygular. */
export async function getDailyXp() {
  const [workouts, sets, habits, trackers, goals, streak] = await Promise.all([
    supabase.from('workout_sessions').select('date').eq('status', 'done'),
    supabase.from('session_sets').select('workout_sessions!inner(date, status)').eq('workout_sessions.status', 'done'),
    supabase.from('habit_logs').select('date'),
    supabase.from('daily_trackers').select('type, value, date').in('type', ['water', 'steps']),
    supabase.from('tracker_settings').select('type, goal').in('type', ['water', 'steps']),
    supabase.from('streak_days').select('date, status').order('date'),
  ]);
  const goal = new Map(must(goals).map((g) => [g.type as string, g.goal as number]));
  const metDays = (type: string) => must(trackers).filter((t) => t.type === type && t.value >= (goal.get(type) ?? Infinity)).map((t) => t.date as string);
  const setRows = must(sets) as unknown as { workout_sessions: { date: string } }[];
  return dailyXp({
    workoutDates: must(workouts).map((w) => w.date as string),
    setDates: setRows.map((s) => s.workout_sessions.date),
    habitDates: must(habits).map((h) => h.date as string),
    waterDays: metDays('water'),
    stepDays: metDays('steps'),
    streak: must(streak).map((s) => ({ date: s.date as string, status: s.status as StreakDayStatus })),
  });
}
