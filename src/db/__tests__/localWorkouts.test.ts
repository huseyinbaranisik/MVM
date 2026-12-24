import {
  adoptWorkout, createWorkout, endedHere, findWorkout, finishWorkout, pendingDone, pendingWorkouts, putSet, removeSet, resolveId, syncWorkouts, workoutsOn,
  type LocalSet, type WorkoutApi, type WorkoutStatus,
} from '../localWorkouts';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  },
});

const offline = { message: 'TypeError: Network request failed' };
const set = (exercise_id: string, set_index: number, weight_kg = 20): LocalSet =>
  ({ exercise_id, set_index, weight_kg, reps: 10, duration_sec: null, completed_at: '2026-12-24T10:00:00Z' });

/** Bellekte sunucu: başlangıç anına göre tekrarsız oturum, set tablosu. `online` false iken her istek düşer. */
function server() {
  const s = {
    online: true, nextId: 100, sessions: new Map<number, { started_at: string; status: WorkoutStatus }>(), sets: new Map<string, LocalSet>(),
    onPut: null as null | (() => void), loseCreateReply: false,
  };
  const net = () => { if (!s.online) throw offline; };
  const api: WorkoutApi = {
    async create(w) {
      net();
      const old = [...s.sessions].find(([, x]) => x.started_at === w.started_at)?.[0];
      const id = old ?? s.nextId++;
      if (!old) s.sessions.set(id, { started_at: w.started_at, status: 'active' });
      if (s.loseCreateReply) { s.loseCreateReply = false; throw offline; }
      return id;
    },
    async putSets(id, sets) { net(); s.onPut?.(); sets.forEach((x) => s.sets.set(`${id}/${x.exercise_id}/${x.set_index}`, x)); },
    async deleteSet(id, e, i) { net(); s.sets.delete(`${id}/${e}/${i}`); },
    async end(id, status) { net(); s.sessions.get(id)!.status = status; },
  };
  return { s, api };
}
const start = () => createWorkout({ template_id: 5, template_name: 'Üst A', date: '2026-12-24' });

beforeEach(() => mem.clear());

describe('telefondaki antrenman', () => {
  it('baştan sona internetsiz yapılır, bağlantı gelince eksiksiz gönderilir', async () => {
    const { s, api } = server();
    s.online = false;
    const w = start();
    putSet(w.id, set('bench', 0));
    putSet(w.id, set('bench', 1));
    putSet(w.id, set('bench', 1, 25)); // düzeltme
    putSet(w.id, set('row', 0));
    removeSet(w.id, { exercise_id: 'row', set_index: 0 });
    finishWorkout(w.id, 'done');
    expect(await syncWorkouts(api)).toBeNull();
    expect(pendingDone()).toHaveLength(1);
    expect(findWorkout(w.id)!.sets.map((x) => x.weight_kg)).toEqual([20, 25]);

    s.online = true;
    expect(await syncWorkouts(api)).toBe('sessions');
    expect([...s.sessions.values()].map((x) => x.status)).toEqual(['done']);
    expect([...s.sets].map(([k, v]) => [k, v.weight_kg])).toEqual([['100/bench/0', 20], ['100/bench/1', 25]]);
    expect(pendingWorkouts()).toHaveLength(0);
    expect(findWorkout(w.id)).toBeUndefined();
    expect(resolveId(w.id)).toBe(100); // açık ekran geçici id ile devam edebilir
    expect(endedHere(100)).toBe(true);
  });

  it('oluşturma yanıtı kaybolursa ikinci antrenman oluşmaz', async () => {
    const { s, api } = server();
    const w = start();
    putSet(w.id, set('bench', 0));
    s.loseCreateReply = true;
    await syncWorkouts(api);
    expect(pendingWorkouts()).toHaveLength(1);
    await syncWorkouts(api);
    expect(s.sessions.size).toBe(1);
    expect(s.sets.size).toBe(1);
  });

  it('gönderim sürerken eklenen set kaybolmaz', async () => {
    const { s, api } = server();
    const w = start();
    putSet(w.id, set('bench', 0));
    s.onPut = () => { s.onPut = null; putSet(w.id, set('bench', 1)); };
    await syncWorkouts(api);
    expect(s.sets.size).toBe(2);
    expect(pendingWorkouts()).toHaveLength(0);
    expect(findWorkout(w.id)!.sets).toHaveLength(2); // etkin antrenman telefonda kalır
  });

  it('sunucu reddederse kayıt silinmez, diğer antrenman yine gönderilir', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { s, api } = server();
    adoptWorkout({ ...start(), id: 7, started_at: 'a' });
    putSet(7, set('bench', 0));
    const other = pendingWorkouts().find((x) => x.id < 0)!;
    putSet(other.id, set('row', 0));
    const put = api.putSets;
    api.putSets = async (id, sets) => { if (id === 7) throw { message: 'internal error', code: 'XX000' }; await put(id, sets); };
    expect(await syncWorkouts(api)).toBe('sessions');
    expect(s.sets.size).toBe(1);
    expect(pendingWorkouts().map((x) => x.id)).toEqual([7]);
  });

  it('açık antrenmana yalnızca set eklenince oturumlar yenilenmez', async () => {
    const { api } = server();
    const w = start();
    await syncWorkouts(api);
    putSet(w.id, set('bench', 0));
    expect(await syncWorkouts(api)).toBe('sets');
  });

  it('olmayan antrenmana yazılamaz; eski temiz kayıtlar yeni antrenmanda silinir', async () => {
    const { api } = server();
    expect(putSet(999, set('bench', 0))).toBe(false);
    createWorkout({ template_id: 1, template_name: null, date: '2026-12-20' });
    await syncWorkouts(api);
    start();
    expect(workoutsOn('2026-12-20')).toHaveLength(0);
    expect(workoutsOn('2026-12-24')).toHaveLength(1);
  });
});
