import { Pedometer } from 'expo-sensors';

import { notify } from '@/db/bus';
import { addTrackerValue } from '@/db/repos/trackers';
import { toDateStr, type DateStr } from '@/services/dates';
import { clearStepLog, readStepCounter, readStepLog, startBackgroundLogging } from '../../modules/mvm-steps';

/** time: okuma anı (epoch ms); eski sürümlerden kalan kayıtta yok. */
export interface CounterState { steps: number; bootTime: number; time?: number }

const KEY = 'mvm.stepCounter';
const BOOT_TOLERANCE = 60_000; // açılış zamanı hesabı birkaç sn oynar
const MAX_DELTA = 100_000; // bozuk okumaya karşı

/**
 * Önceki okumadan bu yana atılan adımlar. Telefon yeniden başlatıldıysa sayaç sıfırdan başlar:
 * açılıştan beri sayılanların hepsi yeni. İlk okumada (önceki yok) yalnızca başlangıç alınır.
 */
export function counterDelta(prev: CounterState | null, cur: CounterState) {
  if (!prev) return 0;
  const sameBoot = Math.abs(cur.bootTime - prev.bootTime) < BOOT_TOLERANCE && cur.steps >= prev.steps;
  const d = sameBoot ? cur.steps - prev.steps : cur.steps;
  return d > 0 && d < MAX_DELTA ? Math.round(d) : 0;
}

const localDay = (ms: number) => toDateStr(new Date(ms));

/** İki okuma arasındaki adımları geçen süreye göre günlere böler (gece yarısını aşan aralıklar için). */
function split(out: Map<DateStr, number>, steps: number, from: number | undefined, to: number, dayOf: (ms: number) => DateStr) {
  const add = (day: DateStr, n: number) => { if (n > 0) out.set(day, (out.get(day) ?? 0) + n); };
  if (from == null || to <= from || dayOf(from) === dayOf(to)) { add(dayOf(to), steps); return; }
  let cursor = from;
  let given = 0;
  for (let guard = 0; guard < 60 && dayOf(cursor) !== dayOf(to); guard++) {
    const midnight = new Date(cursor);
    midnight.setHours(24, 0, 0, 0);
    const end = Math.min(midnight.getTime(), to);
    const n = Math.round((steps * (end - cursor)) / (to - from));
    add(dayOf(cursor), n);
    given += n;
    cursor = end;
  }
  add(dayOf(to), steps - given);
}

/**
 * Sıralı okumalardan günlük adımlar. Her iki okuma arasındaki fark, okumaların zamanına göre güne yazılır;
 * arada gece yarısı varsa süreye göre bölünür. Arka plan okuması 15 dk'da bir olduğu için bölünen aralık kısadır.
 */
export function distributeSteps(prev: CounterState | null, readings: CounterState[], dayOf: (ms: number) => DateStr = localDay) {
  const out = new Map<DateStr, number>();
  let p = prev;
  for (const r of readings) {
    const d = counterDelta(p, r);
    if (d > 0) split(out, d, p?.time, r.time ?? Date.now(), dayOf);
    p = r;
  }
  return out;
}

let busy = false;

/**
 * 'ok': okundu · 'idle': sayaç var ama şu an değer göndermedi (sonra yine denenir) ·
 * 'none': sayaç yok (Expo Go, sensörsüz cihaz) ya da izin yok — yalnızca bu durumda canlı sayıma geçilmeli,
 * yoksa aynı adımlar hem canlı sayımdan hem sayaçtan iki kez eklenir.
 */
export type CounterResult = 'ok' | 'idle' | 'none';

/**
 * Donanım adım sayacını okur; uygulama kapalıyken arka planda (15 dk'da bir) alınmış okumalarla birlikte
 * son işlenen okumadan beri atılan adımları ait oldukları günlere ekler.
 */
export async function syncStepCounter(): Promise<CounterResult> {
  if (busy) return 'ok';
  busy = true;
  try {
    if (!(await Pedometer.requestPermissionsAsync()).granted) return 'none';
    const r = await readStepCounter();
    if (!r) return 'none';
    startBackgroundLogging();
    let prev: CounterState | null = null;
    try { prev = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { prev = null; }
    const readings = [...readStepLog(), ...(r.steps >= 0 ? [r] : [])]
      .filter((x) => x.steps >= 0 && (prev?.time == null || x.time > prev.time))
      .sort((a, b) => a.time - b.time);
    const last = readings.at(-1);
    if (!last) return r.steps < 0 ? 'idle' : 'ok';
    const byDay = distributeSteps(prev, readings);
    // önce kaydet ve günlüğü temizle: yazma başarısız olsa da aynı adımlar ikinci kez eklenmesin
    localStorage.setItem(KEY, JSON.stringify(last));
    clearStepLog(last.time);
    for (const [date, n] of byDay) await addTrackerValue('steps', date, n);
    if (byDay.size) notify('daily_trackers');
    return r.steps < 0 ? 'idle' : 'ok';
  } catch (e) {
    console.warn('Adım sayacı okunamadı', e);
    return 'idle';
  } finally {
    busy = false;
  }
}
