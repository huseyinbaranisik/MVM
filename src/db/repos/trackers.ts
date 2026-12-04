import { notify } from '@/db/bus';
import { enqueueWrite, isNetworkError, pendingTrackerDelta, queuedWrites } from '@/db/offline';
import { maybe, must, supabase } from '@/db/supabase';

export type TrackerType = 'water' | 'steps' | 'sleep' | 'calories';

export interface TrackerSettings {
  type: TrackerType;
  goal: number;
  display_unit: string;
  /** su: bardak ml; adım: elle girilen adım uzunluğu cm (NULL = boydan otomatik) */
  unit_size: number | null;
}

/** Sunucudaki değer + ağ yokken kuyruğa alınmış ve henüz gönderilmemiş farklar. */
export async function getTrackerValue(type: TrackerType, date: string) {
  const r = maybe(await supabase.from('daily_trackers').select('value').eq('type', type).eq('date', date).maybeSingle());
  return Math.max(0, (r?.value ?? 0) + pendingTrackerDelta(type, date));
}

/** Kuyruğa alınmış yazmayı göndermeden doğrudan sunucuya yazar (kuyruk gönderimi için). */
export async function sendTrackerDelta(type: string, date: string, delta: number) {
  must(await supabase.rpc('add_tracker_value', { p_type: type, p_date: date, p_delta: delta }));
}

/** Değere delta ekler; sonuç 0'ın altına inmez (sunucuda atomik). Ağ yoksa kuyruğa alır, bağlantı gelince gönderilir. */
export async function addTrackerValue(type: TrackerType, date: string, delta: number) {
  try {
    await sendTrackerDelta(type, date, delta);
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    enqueueWrite({ kind: 'tracker', type, date, delta });
  }
  notify('daily_trackers');
}

/** Günlük değeri en az `value` yapar (Health Connect senkronu: uygulamada elle eklenen fazlası korunur). */
export async function raiseTrackerValue(type: TrackerType, date: string, value: number) {
  const cur = await getTrackerValue(type, date);
  if (value <= cur) return false;
  must(await supabase.from('daily_trackers').upsert({ type, date, value }, { onConflict: 'user_id,type,date' }));
  return true;
}

export async function getTrackerSettings(type: TrackerType): Promise<TrackerSettings | null> {
  return maybe(await supabase.from('tracker_settings').select('type, goal, display_unit, unit_size').eq('type', type).maybeSingle());
}

export async function updateTrackerSettings(type: TrackerType, patch: Partial<Omit<TrackerSettings, 'type'>>) {
  if (!Object.keys(patch).length) return;
  must(await supabase.from('tracker_settings').update(patch).eq('type', type));
  notify('tracker_settings');
}

export async function getTrackerHistory(type: TrackerType, from: string, to: string): Promise<{ date: string; value: number }[]> {
  const rows: { date: string; value: number }[] = must(await supabase.from('daily_trackers').select('date, value').eq('type', type).gte('date', from).lte('date', to).order('date'));
  const pending = queuedWrites().filter((w) => w.kind === 'tracker' && w.type === type && w.date >= from && w.date <= to);
  if (!pending.length) return rows;
  const byDate = new Map(rows.map((r) => [r.date, r.value]));
  for (const w of pending) if (w.kind === 'tracker') byDate.set(w.date, Math.max(0, (byDate.get(w.date) ?? 0) + w.delta));
  return [...byDate].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
}

export async function getLatestMeasurement(type: string): Promise<number | null> {
  const r = maybe(await supabase.from('body_measurements').select('value').eq('type', type)
    .order('date', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle());
  return r?.value ?? null;
}
