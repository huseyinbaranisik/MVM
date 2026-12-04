import { enqueueWrite, flushQueue, isNetworkError, pendingHabit, pendingTrackerDelta, queuedWrites } from '../offline';

// Jest'te localStorage yok: bellekte basit bir eşdeğeri
const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  },
});

beforeEach(() => mem.clear());

describe('çevrimdışı kuyruk', () => {
  it('ağ hatasını tanır', () => {
    expect(isNetworkError({ message: 'TypeError: Network request failed' })).toBe(true);
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError({ message: 'duplicate key value violates unique constraint' })).toBe(false);
  });

  it('bekleyen su farkları toplanır, görevde son işaret geçerli', () => {
    enqueueWrite({ kind: 'tracker', type: 'water', date: '2026-12-04', delta: 250 });
    enqueueWrite({ kind: 'tracker', type: 'water', date: '2026-12-04', delta: 250 });
    enqueueWrite({ kind: 'tracker', type: 'water', date: '2026-12-04', delta: -250 });
    enqueueWrite({ kind: 'habit', habitId: 7, date: '2026-12-04', done: true });
    enqueueWrite({ kind: 'habit', habitId: 7, date: '2026-12-04', done: false });
    expect(pendingTrackerDelta('water', '2026-12-04')).toBe(250);
    expect(pendingHabit(7, '2026-12-04')).toBe(false);
    expect(queuedWrites().filter((w) => w.kind === 'habit')).toHaveLength(1);
  });

  it('sırayla gönderir; ağ hatasında durur ve kalanları saklar', async () => {
    enqueueWrite({ kind: 'tracker', type: 'water', date: 'd', delta: 1 });
    enqueueWrite({ kind: 'tracker', type: 'water', date: 'd', delta: 2 });
    enqueueWrite({ kind: 'tracker', type: 'water', date: 'd', delta: 3 });
    const sent: number[] = [];
    await flushQueue(async (w) => {
      if (w.kind !== 'tracker') return;
      if (w.delta === 2) throw { message: 'TypeError: Network request failed' };
      sent.push(w.delta);
    });
    expect(sent).toEqual([1]);
    expect(queuedWrites().map((w) => (w.kind === 'tracker' ? w.delta : 0))).toEqual([2, 3]);
    await flushQueue(async (w) => { if (w.kind === 'tracker') sent.push(w.delta); });
    expect(sent).toEqual([1, 2, 3]);
    expect(queuedWrites()).toHaveLength(0);
  });

  it('ağ dışı hatada o yazmayı atar ve devam eder', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    enqueueWrite({ kind: 'tracker', type: 'water', date: 'd', delta: 1 });
    enqueueWrite({ kind: 'tracker', type: 'water', date: 'd', delta: 2 });
    const sent: number[] = [];
    await flushQueue(async (w) => {
      if (w.kind === 'tracker' && w.delta === 1) throw { message: 'permission denied' };
      if (w.kind === 'tracker') sent.push(w.delta);
    });
    expect(sent).toEqual([2]);
    expect(queuedWrites()).toHaveLength(0);
  });
});
