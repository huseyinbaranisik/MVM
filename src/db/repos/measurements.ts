import { notify } from '@/db/bus';
import { must, supabase } from '@/db/supabase';

/** Vücut ölçüleri (cm) */
export const BODY_PARTS = ['waist', 'chest', 'arm', 'thigh', 'hip'] as const;
export type BodyPart = (typeof BODY_PARTS)[number];
export type MeasurementType = 'weight' | 'height' | BodyPart;
export interface Measurement { id: number; value: number; date: string }

/** Aynı gün ikinci kayıt öncekinin üzerine yazar (günde tek değer). */
export async function saveMeasurement(type: MeasurementType, value: number, date: string) {
  must(await supabase.from('body_measurements').upsert({ type, value, date }, { onConflict: 'user_id,type,date' }));
  notify('body_measurements');
}

export async function getMeasurements(type: MeasurementType): Promise<Measurement[]> {
  return must(await supabase.from('body_measurements').select('id, value, date').eq('type', type).order('date').order('id'));
}

/** Tüm bölgelerin ölçüleri, eskiden yeniye. */
export async function getBodyParts(): Promise<Record<BodyPart, Measurement[]>> {
  const lists = await Promise.all(BODY_PARTS.map(getMeasurements));
  return Object.fromEntries(BODY_PARTS.map((p, i) => [p, lists[i]])) as Record<BodyPart, Measurement[]>;
}

export async function deleteMeasurement(id: number) {
  must(await supabase.from('body_measurements').delete().eq('id', id));
  notify('body_measurements');
}
