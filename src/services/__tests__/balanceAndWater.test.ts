import { balanceLevel, weeklySetsByRegion } from '../muscleBalance';
import { waterReminders } from '../waterReminder';

describe('kas dengesi', () => {
  const regionsOf = (id: string) => (id === 'bench' ? { primary: ['chest', 'chest'], secondary: ['triceps', 'chest'] } : { primary: ['back'], secondary: [] });

  it('birincil tam, ikincil yarım set; hafta sayısı ilk antrenmandan', () => {
    // 14 gün = 2 hafta: 8 bench → göğüs 4/hafta, triceps 2/hafta
    const out = weeklySetsByRegion([
      { date: '2026-12-11', exerciseIds: ['bench', 'bench', 'bench', 'bench'] }, { date: '2026-12-20', exerciseIds: ['bench', 'bench', 'bench', 'bench'] },
    ], regionsOf, '2026-12-24');
    expect(out.get('chest')).toBeCloseTo(4);
    expect(out.get('triceps')).toBeCloseTo(2);
    expect(out.get('back')).toBeUndefined();
  });

  it('bir haftadan kısa geçmiş bir hafta sayılır; antrenman yoksa boş', () => {
    expect(weeklySetsByRegion([{ date: '2026-12-24', exerciseIds: ['row', 'row'] }], regionsOf, '2026-12-24').get('back')).toBe(2);
    expect(weeklySetsByRegion([], regionsOf, '2026-12-24').size).toBe(0);
  });

  it('düzeyler', () => {
    expect([0, 9.9, 10, 20, 20.1].map(balanceLevel)).toEqual(['none', 'low', 'good', 'good', 'high']);
  });
});

describe('su hatırlatıcısı', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 24, h, m);
  const today = (now: Date, ml: number) => waterReminders(now, ml, 2000).filter((r) => r.slot < 4).map((r) => r.at.getHours());

  it('yalnızca geride kalınan ilerideki saatler', () => {
    expect(today(at(9), 0)).toEqual([11, 14, 17, 20]);
    expect(today(at(9), 500)).toEqual([14, 17, 20]);
    expect(today(at(15), 0)).toEqual([17, 20]);
    expect(today(at(15), 2000)).toEqual([]);
    expect(today(at(21), 0)).toEqual([]);
  });

  it('yarın için hepsi kurulur, kalan miktar doğru', () => {
    const r = waterReminders(at(21), 1500, 2000);
    expect(r.map((x) => [x.slot, x.at.getDate(), x.remaining])).toEqual([[4, 25, 2000], [5, 25, 2000], [6, 25, 2000], [7, 25, 2000]]);
    expect(waterReminders(at(19), 1500, 2000)[0]).toMatchObject({ slot: 3, remaining: 500 });
  });

  it('kapalıyken (hedef 0) hatırlatma yok', () => {
    expect(waterReminders(at(9), 0, 0)).toEqual([]);
  });
});
