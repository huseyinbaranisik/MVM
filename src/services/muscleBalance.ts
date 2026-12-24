// Kas dengesi: bölge başına haftalık ortalama set. Saf fonksiyonlar.
import { diffDays, type DateStr } from '@/services/dates';

/** Kas grubu başına haftada ~10–20 set, kas gelişimi için yaygın önerilen aralık. */
export const GOOD_SETS = { min: 10, max: 20 } as const;
export type BalanceLevel = 'none' | 'low' | 'good' | 'high';

export const balanceLevel = (setsPerWeek: number): BalanceLevel =>
  setsPerWeek <= 0 ? 'none' : setsPerWeek < GOOD_SETS.min ? 'low' : setsPerWeek <= GOOD_SETS.max ? 'good' : 'high';

/**
 * Birincil bölge 1, ikincil bölge yarım set sayılır (bir harekette ikisi birdense birincil).
 * Hafta sayısı ilk antrenmandan başlar: yeni başlayanın ortalaması boş haftalarla düşmesin.
 */
export function weeklySetsByRegion(
  sessions: { date: DateStr; exerciseIds: string[] }[],
  regionsOf: (exerciseId: string) => { primary: string[]; secondary: string[] },
  to: DateStr,
): Map<string, number> {
  const out = new Map<string, number>();
  if (!sessions.length) return out;
  const first = sessions.reduce((a, s) => (s.date < a ? s.date : a), sessions[0].date);
  const weeks = Math.max(1, (diffDays(to, first) + 1) / 7);
  for (const id of sessions.flatMap((s) => s.exerciseIds)) {
    const { primary, secondary } = regionsOf(id);
    const main = new Set(primary);
    for (const r of main) out.set(r, (out.get(r) ?? 0) + 1 / weeks);
    for (const r of new Set(secondary)) if (!main.has(r)) out.set(r, (out.get(r) ?? 0) + 0.5 / weeks);
  }
  return out;
}
