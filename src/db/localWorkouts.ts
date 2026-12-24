// Antrenman önce telefona yazılır, sunucuya arkadan gönderilir: internet olmasa ya da çok yavaş olsa da setler anında kaydedilir.
// Bu cihazda başlatılan ya da açılan etkin antrenmanın doğru kaynağı buradaki kayıttır; bitip gönderilince silinir.
// shortcut: aynı antrenmanın aynı anda iki telefonda yapılması desteklenmez.
import { isNetworkError, withTimeout } from '@/db/offline';
import { storedSession } from '@/db/storedSession';

export interface LocalSet {
  exercise_id: string; set_index: number; weight_kg: number | null; reps: number | null; duration_sec: number | null; completed_at: string;
}
export type WorkoutStatus = 'active' | 'done' | 'abandoned';
export interface LocalWorkout {
  /** sunucu id'si; henüz oluşturulmadıysa negatif geçici id */
  id: number;
  template_id: number | null;
  template_name: string | null;
  date: string;
  started_at: string;
  ended_at: string | null;
  status: WorkoutStatus;
  sets: LocalSet[];
  /** gönderilmemiş set değişiklikleri (setKey); kayıtta yoksa set silinmiştir */
  dirty: string[];
  /** bitiş durumu gönderilmedi */
  endDirty: boolean;
  /** her değişiklikte artar: gönderim sürerken gelen değişiklik kaybolmasın */
  rev: number;
}
/** alias: geçici id → sunucu id'si (açık ekranlar eski id ile devam eder). ended: burada bitirilen sunucu id'leri. */
interface State { list: LocalWorkout[]; alias: Record<string, number>; ended: number[] }

const KEEP = 50;
const SEND_TIMEOUT = 20_000; // yanıt vermeyen istek gönderimi kilitlemesin
export const setKey = (s: { exercise_id: string; set_index: number }) => `${s.exercise_id}:${s.set_index}`;

/** Kayıt hesaba özeldir ve çıkışta silinmez: gönderilmemiş antrenman, aynı hesap yeniden girince gönderilir. */
const storageKey = () => `mvm.workouts:${storedSession()?.user.id ?? 'none'}`;

function read(): State {
  try {
    const s = JSON.parse(globalThis.localStorage?.getItem(storageKey()) ?? 'null') as State | null;
    if (s) return s;
  } catch { /* bozuk kayıt: boş başla */ }
  return { list: [], alias: {}, ended: [] };
}
const write = (s: State) => globalThis.localStorage?.setItem(storageKey(), JSON.stringify(s));

export const forgetWorkouts = () => globalThis.localStorage?.removeItem(storageKey());

export const resolveId = (id: number) => read().alias[id] ?? id;
export const needsSync = (w: LocalWorkout) => w.id < 0 || w.dirty.length > 0 || w.endDirty;
export const pendingWorkouts = () => read().list.filter(needsSync);
export const endedHere = (id: number) => read().ended.includes(id);

export function findWorkout(id: number): LocalWorkout | undefined {
  const s = read();
  const real = s.alias[id] ?? id;
  return s.list.find((w) => w.id === real);
}

/** O günün buradaki antrenmanları, en yenisi önce. */
export const workoutsOn = (date: string) =>
  read().list.filter((w) => w.date === date).sort((a, b) => b.started_at.localeCompare(a.started_at));

/** Bitmiş ama sunucuya henüz yazılmamış antrenmanlar, en yenisi önce. */
export const pendingDone = () => pendingWorkouts().filter((w) => w.status === 'done').sort((a, b) => b.started_at.localeCompare(a.started_at));

export function createWorkout(x: Pick<LocalWorkout, 'template_id' | 'template_name' | 'date'>): LocalWorkout {
  const s = read();
  const now = Date.now();
  const w: LocalWorkout = {
    ...x, id: -now, started_at: new Date(now).toISOString(), ended_at: null, status: 'active', sets: [], dirty: [], endDirty: false, rev: 0,
  };
  // eski günlerden kalan, gönderilecek bir şeyi olmayan kayıtlar burada temizlenir
  write({ ...s, list: [...s.list.filter((o) => needsSync(o) || o.date === x.date), w] });
  return w;
}

/** Sunucudaki etkin antrenmanı buraya alır; zaten varsa dokunmaz. */
export function adoptWorkout(x: Omit<LocalWorkout, 'dirty' | 'endDirty' | 'rev'>) {
  const s = read();
  if (!s.list.some((w) => w.id === x.id)) write({ ...s, list: [...s.list, { ...x, dirty: [], endDirty: false, rev: 0 }] });
}

function change(id: number, fn: (w: LocalWorkout) => Partial<LocalWorkout>) {
  const s = read();
  const real = s.alias[id] ?? id;
  let found = false;
  const list = s.list.map((w) => {
    if (w.id !== real) return w;
    found = true;
    return { ...w, ...fn(w), rev: w.rev + 1 };
  });
  if (found) write({ ...s, list });
  return found;
}

const mark = (w: LocalWorkout, key: string) => (w.dirty.includes(key) ? w.dirty : [...w.dirty, key]);

export const putSet = (id: number, set: LocalSet) =>
  change(id, (w) => ({ sets: [...w.sets.filter((x) => setKey(x) !== setKey(set)), set], dirty: mark(w, setKey(set)) }));

export const removeSet = (id: number, set: { exercise_id: string; set_index: number }) =>
  change(id, (w) => ({ sets: w.sets.filter((x) => setKey(x) !== setKey(set)), dirty: mark(w, setKey(set)) }));

export const finishWorkout = (id: number, status: 'done' | 'abandoned', at = new Date().toISOString()) =>
  change(id, () => ({ status, ended_at: at, endDirty: true }));

/** Sunucuda oluştu: geçici id yerine gerçek id. Hemen yazılır ki uygulama kapanırsa ikinci kez oluşturulmasın. */
function assignId(tempId: number, serverId: number) {
  const s = read();
  const alias = Object.fromEntries([...Object.entries(s.alias), [String(tempId), serverId] as [string, number]].slice(-KEEP));
  write({ ...s, alias, list: s.list.map((w) => (w.id === tempId ? { ...w, id: serverId } : w)) });
}

/** Gönderim bitti; bu sırada yeni değişiklik gelmediyse temiz sayılır, bitmiş antrenman kayıttan düşer. */
function settle(id: number, rev: number) {
  const s = read();
  const w = s.list.find((x) => x.id === id);
  if (!w || w.rev !== rev) return;
  if (w.status === 'active') write({ ...s, list: s.list.map((x) => (x.id === id ? { ...x, dirty: [], endDirty: false } : x)) });
  else write({ ...s, list: s.list.filter((x) => x.id !== id), ended: [...s.ended, id].slice(-KEEP) });
}

export interface WorkoutApi {
  /** aynı antrenman daha önce oluşmuşsa onun id'sini döner */
  create: (w: LocalWorkout) => Promise<number>;
  putSets: (sessionId: number, sets: LocalSet[]) => Promise<void>;
  deleteSet: (sessionId: number, exerciseId: string, setIndex: number) => Promise<void>;
  end: (sessionId: number, status: WorkoutStatus, endedAt: string | null) => Promise<void>;
}

async function sendWorkout(w: LocalWorkout, api: WorkoutApi) {
  let id = w.id;
  if (id < 0) {
    id = await withTimeout(api.create(w), SEND_TIMEOUT);
    assignId(w.id, id);
  }
  // gönderim sürerken set eklenebilir: değişiklik kalmayana kadar tekrarla
  for (let now = findWorkout(id); now && needsSync(now); now = findWorkout(id)) {
    const byKey = new Map(now.sets.map((s) => [setKey(s), s]));
    const changed = now.dirty.flatMap((k) => byKey.get(k) ?? []);
    if (changed.length) await withTimeout(api.putSets(id, changed), SEND_TIMEOUT);
    for (const key of now.dirty.filter((k) => !byKey.has(k))) {
      const cut = key.lastIndexOf(':');
      await withTimeout(api.deleteSet(id, key.slice(0, cut), Number(key.slice(cut + 1))), SEND_TIMEOUT);
    }
    if (now.endDirty) await withTimeout(api.end(id, now.status, now.ended_at), SEND_TIMEOUT);
    settle(id, now.rev);
  }
}

/** 'sessions': antrenman oluştu ya da bitti · 'sets': yalnızca setler · null: gönderilen yok */
export type Synced = 'sessions' | 'sets' | null;
let running: Promise<Synced> | null = null;

/**
 * Bekleyen antrenmanları gönderir. Tüm adımlar tekrarlanabilir olduğu için yarıda kalırsa baştan denenir.
 * Hata olursa kayıt silinmez (setler kaybolmaz), sonraki denemeye kalır. Aynı anda tek gönderim çalışır.
 */
export function syncWorkouts(api: WorkoutApi): Promise<Synced> {
  running ??= (async () => {
    let sent: Synced = null;
    for (const w of pendingWorkouts()) {
      try {
        await sendWorkout(w, api);
        // bitmiş antrenman gönderilince kayıttan düşer
        if (w.id < 0 || !findWorkout(w.id)) sent = 'sessions';
        else sent ??= 'sets';
      } catch (e) {
        if (isNetworkError(e)) break;
        console.warn('Antrenman gönderilemedi, sonra yeniden denenecek', e);
      }
    }
    return sent;
  })().finally(() => { running = null; });
  return running;
}
