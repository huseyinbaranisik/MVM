import { notify } from '@/db/bus';
import {
  adoptWorkout, createWorkout, endedHere, findWorkout, finishWorkout, pendingDone, putSet, removeSet, resolveId, syncWorkouts, workoutsOn,
  type LocalSet, type WorkoutApi,
} from '@/db/localWorkouts';
import { withTimeout } from '@/db/offline';
import { maybe, must, supabase } from '@/db/supabase';
import { bestsByExercise } from '@/services/workout';

/** Bir günün antrenman ilerlemesi: o günkü oturumda tamamlanan set / şablondaki toplam set. */
export async function getDayWorkoutProgress(date: string, templateId: number | null) {
  const [tpl, sess] = await Promise.all([
    templateId ? supabase.from('template_exercises').select('sets').eq('template_id', templateId) : Promise.resolve({ data: [], error: null }),
    // bir günde birden fazla antrenman olabilir: ilerleme şablona göre
    (templateId ? supabase.from('workout_sessions').select('status, session_sets(count)').eq('template_id', templateId)
      : supabase.from('workout_sessions').select('status, session_sets(count)')).eq('date', date).neq('status', 'abandoned')
      .order('id', { ascending: false }).limit(1),
  ]);
  const total = must(tpl).reduce((a, t) => a + (t as { sets: number }).sets, 0);
  // telefondaki kayıt sunucudakinden önce gelir (gönderilmemiş setler de görünsün)
  const local = workoutsOn(date).find((w) => w.status !== 'abandoned' && (templateId == null || w.template_id === templateId));
  if (local) return { totalSets: total, doneSets: local.sets.length, finished: local.status === 'done' };
  const s = must(sess)[0];
  const done = (s?.session_sets as unknown as { count: number }[] | undefined)?.[0]?.count ?? 0;
  return { totalSets: total, doneSets: done, finished: s?.status === 'done' };
}

export interface Session {
  id: number;
  template_id: number | null;
  date: string;
  started_at: string;
  ended_at: string | null;
  status: 'active' | 'done' | 'abandoned';
}

export interface SessionSet {
  id: number;
  exercise_id: string;
  set_index: number;
  weight_kg: number | null;
  reps: number | null;
  duration_sec: number | null;
}

const SET_COLS = 'id, exercise_id, set_index, weight_kg, reps, duration_sec';

async function getActiveSession(date: string): Promise<Session | null> {
  const s = maybe(await supabase.from('workout_sessions').select('*').eq('date', date).eq('status', 'active')
    .order('id', { ascending: false }).limit(1).maybeSingle()) as Session | null;
  return s && !endedHere(s.id) ? s : null; // önbellekten gelen eski yanıt, burada bitirilen antrenmanı açık gösterebilir
}

// ---- telefondaki antrenmanın sunucuya gönderimi; her adım tekrarlanabilir ----

const api: WorkoutApi = {
  async create(w) {
    // yanıtı kaybolmuş bir önceki deneme kaydı oluşturmuş olabilir: başlangıç anından bulunur.
    // neq: adres her seferinde farklı olsun ki önbellekteki eski "yok" yanıtı kullanılmasın
    const old = must(await supabase.from('workout_sessions').select('id').eq('started_at', w.started_at).neq('id', -Date.now()).limit(1));
    if (old.length) return old[0].id as number;
    const insert = (template_id: number | null) => supabase.from('workout_sessions')
      .insert({ template_id, date: w.date, started_at: w.started_at, status: 'active' }).select('id').single();
    const r = await insert(w.template_id);
    // şablon bu arada silinmiş: antrenman şablonsuz kaydedilir
    return must(r.error?.code === '23503' ? await insert(null) : r).id as number;
  },
  async putSets(session_id, sets) {
    const { error } = await supabase.from('session_sets').upsert(sets.map((s) => ({ session_id, ...s })), { onConflict: 'session_id,exercise_id,set_index' });
    if (error) throw error;
  },
  async deleteSet(sessionId, exerciseId, setIndex) {
    const { error } = await supabase.from('session_sets').delete().eq('session_id', sessionId).eq('exercise_id', exerciseId).eq('set_index', setIndex);
    if (error) throw error;
  },
  async end(id, status, ended_at) {
    const { error } = await supabase.from('workout_sessions').update({ status, ended_at }).eq('id', id);
    if (error) throw error;
  },
};

/** Bekleyen antrenmanı arkada gönderir; hata olursa kayıt telefonda kalır, OfflineSync yeniden dener. */
export async function pushWorkouts() {
  const sent = await syncWorkouts(api);
  if (sent === 'sessions') notify('workout_sessions', 'session_sets');
  else if (sent) notify('session_sets');
}

/** O gün için açık oturum varsa onu, yoksa yenisini döner. Antrenman telefonda hemen başlar, sunucuya arkadan yazılır. */
export async function startSession(templateId: number, date: string, templateName: string | null): Promise<number> {
  const local = workoutsOn(date).find((w) => w.status === 'active');
  if (local) return local.id;
  const open = await withTimeout(getActiveSession(date), 4000).catch(() => null);
  if (open) return open.id;
  const w = createWorkout({ template_id: templateId, template_name: templateName, date });
  notify('workout_sessions');
  void pushWorkouts();
  return w.id;
}

export async function getSession(sessionId: number): Promise<(Session & { template_name: string | null }) | null> {
  const local = findWorkout(sessionId);
  if (local) return local;
  const id = resolveId(sessionId);
  if (id < 0) return null;
  const s = maybe(await supabase.from('workout_sessions').select('*, workout_templates(name)').eq('id', id).maybeSingle());
  if (!s) return null;
  const { workout_templates: t, ...rest } = s as Session & { workout_templates: { name: string } | null };
  const session = { ...rest, template_name: t?.name ?? null };
  if (session.status === 'active') {
    const sets = must(await supabase.from('session_sets').select('exercise_id, set_index, weight_kg, reps, duration_sec, completed_at').eq('session_id', id).order('id'));
    adoptWorkout({ ...session, sets: sets as LocalSet[] });
  }
  return session;
}

const toSessionSets = (sets: LocalSet[]): SessionSet[] => sets.map(({ completed_at: _, ...s }, i) => ({ id: i, ...s }));

export async function getSessionSets(sessionId: number): Promise<SessionSet[]> {
  const local = findWorkout(sessionId);
  if (local) return toSessionSets(local.sets);
  return must(await supabase.from('session_sets').select(SET_COLS).eq('session_id', resolveId(sessionId)).order('id'));
}

/** Telefonda bitmiş, henüz gönderilmemiş son antrenmandaki setleri; hareket orada yoksa null. */
export function localPreviousSets(exerciseId: string): SessionSet[] | null {
  const w = pendingDone().find((x) => x.sets.some((s) => s.exercise_id === exerciseId));
  return w ? toSessionSets(w.sets.filter((s) => s.exercise_id === exerciseId)).sort((a, b) => a.set_index - b.set_index) : null;
}

/** Hareketin son bitmiş oturumdaki setleri ("önceki değerler"). */
export async function getPreviousSets(exerciseId: string): Promise<SessionSet[]> {
  const last = must(await supabase.from('session_sets').select('session_id, workout_sessions!inner(started_at, status)')
    .eq('exercise_id', exerciseId).eq('workout_sessions.status', 'done')
    .order('workout_sessions(started_at)', { ascending: false }).limit(1));
  if (!last.length) return [];
  return must(await supabase.from('session_sets').select(SET_COLS)
    .eq('session_id', last[0].session_id).eq('exercise_id', exerciseId).order('set_index'));
}

// Set ve bitiş yazmaları telefona hemen yapılır; antrenman ekranı getSession ile kaydı buraya almış olur.
function requireLocal(found: boolean) {
  if (!found) throw new Error('Antrenman bulunamadı');
}

/** Setin tamamlanması: aynı set varsa güncellenir. */
export async function saveSet(sessionId: number, exerciseId: string, setIndex: number,
  v: { weight_kg: number | null; reps: number | null; duration_sec: number | null }) {
  requireLocal(putSet(sessionId, { exercise_id: exerciseId, set_index: setIndex, ...v, completed_at: new Date().toISOString() }));
  notify('session_sets');
  void pushWorkouts();
}

export async function deleteSet(sessionId: number, exerciseId: string, setIndex: number) {
  requireLocal(removeSet(sessionId, { exercise_id: exerciseId, set_index: setIndex }));
  notify('session_sets');
  void pushWorkouts();
}

export async function endSession(id: number, status: 'done' | 'abandoned') {
  requireLocal(finishWorkout(id, status));
  notify('workout_sessions');
  void pushWorkouts();
}

/** Hareket bazında bu oturumdan önceki en iyi ağırlık ve tahmini 1RM (Epley). */
export async function getPreviousBests(sessionId: number) {
  const ids = [...new Set((await getSessionSets(sessionId)).map((s) => s.exercise_id))];
  if (!ids.length) return new Map<string, { maxKg: number; maxE1rm: number }>();
  const rows = must(await supabase.from('session_sets').select('exercise_id, weight_kg, reps, workout_sessions!inner(status)')
    .in('exercise_id', ids).neq('session_id', resolveId(sessionId)).eq('workout_sessions.status', 'done').not('weight_kg', 'is', null));
  return bestsByExercise(rows);
}

/** Tarih aralığında antrenmanı bitirilmiş günler. */
export async function getWorkoutDates(from: string, to: string) {
  const rows = must(await supabase.from('workout_sessions').select('date').eq('status', 'done').gte('date', from).lte('date', to));
  return new Set([...rows.map((r) => r.date as string), ...pendingDone().map((w) => w.date).filter((d) => d >= from && d <= to)]);
}

/** Aynı şablonun bu oturumdan önceki son bitmiş oturumu (kıyas için). */
export async function getPreviousTemplateSession(sessionId: number, templateId: number | null) {
  if (!templateId) return null;
  const id = resolveId(sessionId);
  // henüz gönderilmemiş antrenmanın sunucuda id'si yok: sunucudakilerin hepsi ondan öncedir
  const prev = maybe(await supabase.from('workout_sessions').select('id, started_at, ended_at').eq('template_id', templateId)
    .eq('status', 'done').lt('id', id < 0 ? Number.MAX_SAFE_INTEGER : id).order('id', { ascending: false }).limit(1).maybeSingle());
  if (!prev) return null;
  return { ...prev, sets: await getSessionSets(prev.id) };
}
