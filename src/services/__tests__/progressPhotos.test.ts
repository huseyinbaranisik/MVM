import { exifDate, galleryRows, weightNear } from '../progressPhotos';

describe('ilerleme fotoğrafları', () => {
  it('çekim günü EXIF\'ten okunur', () => {
    expect(exifDate({ DateTimeOriginal: '2026:11:03 08:12:00', DateTime: '2026:12:01 10:00:00' }, '2026-12-24')).toBe('2026-11-03');
    expect(exifDate({ DateTime: '2026:12:01 10:00:00' }, '2026-12-24')).toBe('2026-12-01');
  });

  it('eksik, bozuk ya da gelecekteki tarih kullanılmaz', () => {
    expect(exifDate(null, '2026-12-24')).toBeNull();
    expect(exifDate({}, '2026-12-24')).toBeNull();
    expect(exifDate({ DateTimeOriginal: '0000:00:00 00:00:00' }, '2026-12-24')).toBeNull();
    expect(exifDate({ DateTimeOriginal: '2026:02:31 10:00:00' }, '2026-12-24')).toBeNull();
    expect(exifDate({ DateTimeOriginal: '2027:01:01 10:00:00' }, '2026-12-24')).toBeNull();
  });

  it('galeri en yeniden eskiye, aylara ve satırlara bölünür', () => {
    const p = (id: number, date: string) => ({ id, date });
    const rows = galleryRows([p(1, '2026-11-01'), p(2, '2026-12-01'), p(3, '2026-12-02'), p(4, '2026-12-03'), p(5, '2026-12-04')]);
    expect(rows.map((r) => (r.kind === 'month' ? r.month : r.photos.map((x) => x.id)))).toEqual(['2026-12', [5, 4, 3], [2], '2026-11', [1]]);
    expect(galleryRows([])).toEqual([]);
  });

  it('kilo en yakın kayıttan alınır, uzaksa gösterilmez', () => {
    const w = [{ date: '2026-11-01', value: 80 }, { date: '2026-11-10', value: 78 }];
    expect(weightNear(w, '2026-11-08')).toBe(78);
    expect(weightNear(w, '2026-11-03')).toBe(80);
    expect(weightNear(w, '2026-12-24')).toBeNull();
  });
});
