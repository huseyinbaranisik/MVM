import { t } from '@/i18n';
// XP her seferinde kayıtlı veriden hesaplanır (kalıcı XP tablosu yok): geçmiş sayılır, aynı iş iki kez sayılmaz.

export const XP_RULES = {
  workout: 50, // tamamlanan her antrenman
  set: 10, // tamamlanan antrenmandaki her set
  habit: 5, // işaretlenen her alışkanlık
  waterDay: 10, // su hedefinin tuttuğu gün
  stepDay: 10, // adım hedefinin tuttuğu gün
  streakDay: 5, // seri günü × o günkü seri uzunluğu …
  streakCap: 10, // … en fazla bu uzunluğa kadar (günde en çok 50)
  levelBase: 100, // 1 → 2 için gereken XP
  levelStep: 50, // her seviyede artış
};

/** Rank'lar ve rozet renkleri (tema dışı sabit: metal tonları her temada aynı okunur). */
export const RANKS: { from: number; name: string; color: string }[] = [
  { from: 1, name: t('Çaylak'), color: '#9AA3AD' },
  { from: 5, name: t('Demir'), color: '#7D8790' },
  { from: 10, name: t('Bronz'), color: '#B87333' },
  { from: 15, name: t('Gümüş'), color: '#C0C7CF' },
  { from: 20, name: t('Altın'), color: '#E2B33C' },
  { from: 30, name: t('Platin'), color: '#6FC3C0' },
  { from: 40, name: t('Elmas'), color: '#6FA8F2' },
  { from: 50, name: t('Usta'), color: '#B07CF0' },
  { from: 65, name: t('Efsane'), color: '#F0647A' },
];

export type StreakDayStatus = 'completed' | 'frozen' | 'missed';

/** Tarih sırasındaki seri günlerinden XP: tamamlanan gün sayacı artırır, dondurulan korur (XP yok), kaçırılan sıfırlar. */
export function streakXp(statuses: StreakDayStatus[]) {
  let run = 0;
  let xp = 0;
  for (const s of statuses) {
    if (s === 'completed') xp += XP_RULES.streakDay * Math.min(++run, XP_RULES.streakCap);
    else if (s === 'missed') run = 0;
  }
  return xp;
}

export interface XpSources { workouts?: number; sets: number; habitLogs: number; waterDays: number; stepDays: number; streak: StreakDayStatus[] }

export function totalXp(s: XpSources) {
  return (s.workouts ?? 0) * XP_RULES.workout + s.sets * XP_RULES.set + s.habitLogs * XP_RULES.habit + s.waterDays * XP_RULES.waterDay
    + s.stepDays * XP_RULES.stepDay + streakXp(s.streak);
}

export const rankInfo = (level: number) => [...RANKS].reverse().find((r) => level >= r.from)!;
export const rankOf = (level: number) => rankInfo(level).name;

/** Seri dondurma hakkı bu kadar seviyede bir kazanılır. */
export const FREEZE_EVERY = 4;

/** Seviye yolundaki bir durağın ödülü: rank başlangıcında yeni rank, her 4. seviyede dondurma hakkı, diğerlerinde yok. */
export function levelReward(level: number): { kind: 'rank'; name: string; color: string } | { kind: 'freeze' } | null {
  if (level <= 1) return null;
  const r = RANKS.find((x) => x.from === level);
  if (r) return { kind: 'rank', name: r.name, color: r.color };
  return level % FREEZE_EVERY === 0 ? { kind: 'freeze' } : null;
}

/** from'dan (hariç) to'ya (dahil) atlanırken kazanılan dondurma hakkı sayısı. */
export function freezesBetween(from: number, to: number) {
  let n = 0;
  for (let l = from + 1; l <= to; l++) if (levelReward(l)?.kind === 'freeze') n++;
  return n;
}

/** Bir seviyeye ulaşmak için gereken toplam XP. */
export function xpForLevel(level: number) {
  let xp = 0;
  for (let l = 1; l < level; l++) xp += XP_RULES.levelBase + XP_RULES.levelStep * (l - 1);
  return xp;
}

/** Toplam XP → seviye, seviye içindeki ilerleme ve bir sonraki seviyeye gereken XP. */
export function levelFromXp(xp: number) {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  let needed = XP_RULES.levelBase;
  while (rest >= needed) {
    rest -= needed;
    level++;
    needed = XP_RULES.levelBase + XP_RULES.levelStep * (level - 1);
  }
  return { level, intoLevel: rest, needed, rank: rankOf(level), total: Math.max(0, Math.floor(xp)) };
}

/** XP'nin tarihli kaynakları: her öğe bir olayın günü (aynı gün birden çok olabilir). */
export interface XpEvents {
  workoutDates: string[]; setDates: string[]; habitDates: string[]; waterDays: string[]; stepDays: string[];
  /** tarih sırasında */
  streak: { date: string; status: StreakDayStatus }[];
}

/** Gün başına kazanılan XP; toplamı totalXp ile aynıdır (seri XP'si de seri sayacıyla gün gün dağıtılır). */
export function dailyXp(e: XpEvents) {
  const out = new Map<string, number>();
  const add = (d: string, xp: number) => out.set(d, (out.get(d) ?? 0) + xp);
  e.workoutDates.forEach((d) => add(d, XP_RULES.workout));
  e.setDates.forEach((d) => add(d, XP_RULES.set));
  e.habitDates.forEach((d) => add(d, XP_RULES.habit));
  e.waterDays.forEach((d) => add(d, XP_RULES.waterDay));
  e.stepDays.forEach((d) => add(d, XP_RULES.stepDay));
  let run = 0;
  for (const s of e.streak) {
    if (s.status === 'completed') add(s.date, XP_RULES.streakDay * Math.min(++run, XP_RULES.streakCap));
    else if (s.status === 'missed') run = 0;
  }
  return out;
}

/** Aralıktaki her gün için o güne kadar biriken toplam XP (aralık öncesi kazanılanlar dahil). */
export function cumulativeXp(daily: Map<string, number>, days: string[]) {
  const sorted = [...daily].sort(([a], [b]) => a.localeCompare(b));
  let total = 0;
  let i = 0;
  return days.map((date) => {
    while (i < sorted.length && sorted[i][0] <= date) total += sorted[i++][1];
    return { date, value: total };
  });
}
