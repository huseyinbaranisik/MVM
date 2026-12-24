// İlerleme fotoğraflarının saf mantığı (DB'ye dokunmaz, Jest'te test edilir).
import { diffDays, type DateStr } from '@/services/dates';

/**
 * Fotoğrafın çekildiği gün (EXIF 'YYYY:MM:DD HH:MM:SS'). Bilgi yoksa, bozuksa ya da gelecekteyse null
 * (WhatsApp vb. uygulamalar EXIF'i siler).
 */
export function exifDate(exif: Record<string, unknown> | null | undefined, now: DateStr): DateStr | null {
  for (const key of ['DateTimeOriginal', 'DateTimeDigitized', 'DateTime']) {
    const m = /^(\d{4})[:-](\d{2})[:-](\d{2})/.exec(String(exif?.[key] ?? ''));
    if (!m) continue;
    const [, y, mo, d] = m;
    const parsed = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
    const real = Number(y) >= 1990 && parsed.getUTCMonth() === Number(mo) - 1 && parsed.getUTCDate() === Number(d);
    const date = `${y}-${mo}-${d}`;
    if (real && date <= now) return date;
  }
  return null;
}

export type GalleryRow<T> = { kind: 'month'; month: string } | { kind: 'photos'; key: string; photos: T[] };

/** Galeri satırları: en yeni ay üstte, her ay için bir başlık ve `columns` fotoğraflık satırlar. Girdi eskiden yeniye. */
export function galleryRows<T extends { id: number; date: DateStr }>(photos: T[], columns = 3): GalleryRow<T>[] {
  const rows: GalleryRow<T>[] = [];
  let month = '';
  for (const p of [...photos].reverse()) {
    if (p.date.slice(0, 7) !== month) {
      month = p.date.slice(0, 7);
      rows.push({ kind: 'month', month });
    }
    const last = rows.at(-1);
    if (last?.kind === 'photos' && last.photos.length < columns) last.photos.push(p);
    else rows.push({ kind: 'photos', key: String(p.id), photos: [p] });
  }
  return rows;
}

/** O güne en yakın kilo kaydı; `maxDays` günden uzaksa null (eski bir kiloyu o günün kilosu gibi göstermemek için). */
export function weightNear(weights: { date: DateStr; value: number }[], date: DateStr, maxDays = 7): number | null {
  let best: { gap: number; value: number } | null = null;
  for (const w of weights) {
    const gap = Math.abs(diffDays(w.date, date));
    if (gap <= maxDays && (!best || gap < best.gap)) best = { gap, value: w.value };
  }
  return best?.value ?? null;
}
