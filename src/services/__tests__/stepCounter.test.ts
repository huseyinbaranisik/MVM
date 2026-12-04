import { counterDelta, distributeSteps } from '../stepCounter';

// jest.mock çağrıları içe aktarmadan önce çalışacak şekilde yukarı taşınır
jest.mock('expo-sensors', () => ({ Pedometer: {} }));
jest.mock('@/db/repos/trackers', () => ({ addTrackerValue: jest.fn() }));
jest.mock('@/db/bus', () => ({ notify: jest.fn() }));
jest.mock('../../../modules/mvm-steps', () => ({ readStepCounter: jest.fn(), readStepLog: jest.fn(() => []), clearStepLog: jest.fn(), startBackgroundLogging: jest.fn() }));


describe('counterDelta', () => {
  const boot = 1_700_000_000_000;
  it('ilk okumada yalnızca başlangıç alınır', () => {
    expect(counterDelta(null, { steps: 5000, bootTime: boot })).toBe(0);
  });
  it('aynı açılışta aradaki fark (kapalıyken atılanlar dahil)', () => {
    expect(counterDelta({ steps: 5000, bootTime: boot }, { steps: 7300, bootTime: boot + 2000 })).toBe(2300);
  });
  it('telefon yeniden başlatıldıysa açılıştan beri sayılanlar', () => {
    expect(counterDelta({ steps: 9000, bootTime: boot }, { steps: 1200, bootTime: boot + 86_400_000 })).toBe(1200);
  });
  it('sayaç geri gittiyse (aynı açılış görünse de) açılıştan beri sayılanlar; bozuk değer eklenmez', () => {
    expect(counterDelta({ steps: 9000, bootTime: boot }, { steps: 300, bootTime: boot })).toBe(300);
    expect(counterDelta({ steps: 0, bootTime: boot }, { steps: 500_000, bootTime: boot })).toBe(0);
  });
});

describe('distributeSteps', () => {
  const boot = 1_700_000_000_000;
  // yerel saatle zaman: (gün, saat, dakika) → epoch ms
  const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m).getTime();
  const r = (steps: number, time: number) => ({ steps, bootTime: boot, time });

  it('aynı gündeki okumalar o güne yazılır', () => {
    const out = distributeSteps(r(1000, at(3, 9)), [r(1500, at(3, 9, 15)), r(4000, at(3, 18))]);
    expect([...out]).toEqual([['2026-11-03', 3000]]);
  });

  it('akşam atılıp ertesi sabah okunan adımlar arka plan okumalarıyla doğru güne gider', () => {
    // 18:00'de 1000, 22:00'de (arka plan) 6000, ertesi sabah 08:00'de 6200
    const out = distributeSteps(r(1000, at(3, 18)), [r(6000, at(3, 22)), r(6200, at(4, 8))]);
    expect(out.get('2026-11-03')! + out.get('2026-11-04')!).toBe(5200);
    expect(out.get('2026-11-03')).toBeGreaterThanOrEqual(5000);
  });

  it('gece yarısını aşan tek aralık süreye göre bölünür', () => {
    const out = distributeSteps(r(0, at(3, 23, 45)), [r(100, at(4, 0, 15))]);
    expect(out.get('2026-11-03')).toBe(50);
    expect(out.get('2026-11-04')).toBe(50);
  });

  it('zamanı olmayan eski kayıttan sonraki ilk fark okumanın gününe yazılır', () => {
    const out = distributeSteps({ steps: 1000, bootTime: boot }, [r(1800, at(4, 10))]);
    expect([...out]).toEqual([['2026-11-04', 800]]);
  });

  it('önceki okuma yoksa yalnızca başlangıç alınır', () => {
    expect(distributeSteps(null, [r(5000, at(3, 9))]).size).toBe(0);
  });
});
