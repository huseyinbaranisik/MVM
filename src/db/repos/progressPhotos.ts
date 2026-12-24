import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { notify } from '@/db/bus';
import { must, supabase } from '@/db/supabase';
import { today, type DateStr } from '@/services/dates';
import { exifDate } from '@/services/progressPhotos';

const BUCKET = 'progress-photos';
const URL_TTL = 86_400; // imzalı adres 1 gün geçerli
const MAX_WIDTH = 1440;

export interface ProgressPhoto {
  id: number;
  date: DateStr;
  path: string;
  /** imzalı adres; alınamadıysa (ağ yok) null */
  url: string | null;
}

/** Kullanıcının fotoğrafları, eskiden yeniye. Bucket özel: yalnızca kısa ömürlü imzalı adresle açılır. */
export async function getProgressPhotos(): Promise<ProgressPhoto[]> {
  // sunucu en çok 1000 satır döner: sınır aşılırsa eskiler değil yeniler kalsın diye tersten sorgulanır
  const rows = must(await supabase.from('progress_photos').select('id, date, path')
    .order('date', { ascending: false }).order('id', { ascending: false })).reverse();
  if (!rows.length) return [];
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(rows.map((r) => r.path as string), URL_TTL);
  const urls = new Map((data ?? []).map((u) => [u.path, u.signedUrl]));
  return rows.map((r) => ({ id: r.id as number, date: r.date as DateStr, path: r.path as string, url: urls.get(r.path as string) || null }));
}

/** Küçültür ve yeniden JPEG'e yazar; bu sırada konum dahil tüm EXIF bilgisi silinir. */
async function shrink(uri: string) {
  const image = await ImageManipulator.manipulate(uri, { maxWidth: MAX_WIDTH }).renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 })).uri;
}

async function upload(uid: string, uri: string, date: DateStr) {
  const file = new File(await shrink(uri));
  try {
    const path = `${uid}/${date}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    must(await supabase.storage.from(BUCKET).upload(path, await file.arrayBuffer(), { contentType: 'image/jpeg' }));
    const { error } = await supabase.from('progress_photos').insert({ date, path });
    if (error) {
      await supabase.storage.from(BUCKET).remove([path]); // satırı olmayan dosya kalmasın
      throw error;
    }
  } finally {
    if (file.exists) file.delete(); // küçültülmüş kopya önbellekte kalmasın
  }
}

export interface AddResult { added: number; failed: number; denied?: boolean }

/**
 * Kameradan bir ya da galeriden birden çok fotoğraf ekler. Kamera fotoğrafı bugüne, galeridekiler çekildikleri güne
 * (bilgi yoksa bugüne) yazılır. onStart: seçim bitip yükleme başlayınca.
 */
export async function addProgressPhotos(from: 'camera' | 'library', onStart: () => void): Promise<AddResult> {
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return { added: 0, failed: 0, denied: true };
  const res = from === 'camera'
    ? await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 1 })
    : await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 1, exif: true, allowsMultipleSelection: true });
  if (res.canceled) return { added: 0, failed: 0 };
  onStart();
  const uid = (await supabase.auth.getSession()).data.session?.user.id;
  if (!uid) throw new Error('Oturum yok');
  const now = today();
  let added = 0;
  let failed = 0;
  // sırayla: büyük fotoğrafların aynı anda belleğe açılmasını önler
  for (const a of res.assets) {
    try {
      await upload(uid, a.uri, from === 'camera' ? now : exifDate(a.exif, now) ?? now);
      added++;
    } catch (e) {
      console.warn('İlerleme fotoğrafı yüklenemedi', e);
      failed++;
    }
  }
  if (added) notify('progress_photos');
  return { added, failed };
}

export async function setProgressPhotoDate(id: number, date: DateStr) {
  must(await supabase.from('progress_photos').update({ date }).eq('id', id).select('id').single());
  notify('progress_photos');
}

export async function deleteProgressPhoto(p: Pick<ProgressPhoto, 'id' | 'path'>) {
  must(await supabase.storage.from(BUCKET).remove([p.path]));
  const { error } = await supabase.from('progress_photos').delete().eq('id', p.id);
  if (error) throw error;
  notify('progress_photos');
}

/** Hesap silinirken: kullanıcının klasöründeki tüm dosyalar (tablo satırları hesapla birlikte silinir). */
export async function deleteAllProgressPhotos() {
  const uid = (await supabase.auth.getSession()).data.session?.user.id;
  if (!uid) throw new Error('Oturum yok');
  for (;;) {
    const files = must(await supabase.storage.from(BUCKET).list(uid, { limit: 1000 }));
    if (!files.length) return;
    const removed = must(await supabase.storage.from(BUCKET).remove(files.map((f) => `${uid}/${f.name}`)));
    if (!removed.length) throw new Error('Fotoğraflar silinemedi');
  }
}
