// Bağlantısız kullanım.
// 1) Okuma önbelleği: Supabase'e giden her GET/HEAD yanıtı cihazda saklanır; ağ yoksa son yanıt döner,
//    böylece uygulama son bilinen verilerle açılır.
// 2) Yazma kuyruğu: su/adım ekleme ve görev işaretleme ağ yokken kuyruğa yazılır, ekranda hemen görünür
//    (okumalar kuyruktaki değişiklikleri üstüne ekler) ve bağlantı gelince sırayla gönderilir.

const CACHE_PREFIX = 'mvm.cache:';
const CACHE_INDEX = 'mvm.cacheIndex';
const CACHE_MAX = 400;
const QUEUE_KEY = 'mvm.offlineQueue';
/** Telefona indirilmiş antrenman planları (src/db/repos/workoutPlan.ts) */
export const PLANS_KEY = 'mvm.plans';

const store = () => globalThis.localStorage as Storage | undefined;

/** supabase-js ağ hatasını fırlatmaz, `{ message: 'TypeError: Network request failed' }` gibi bir hata döner. */
export function isNetworkError(e: unknown) {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  return e instanceof TypeError || /network request failed|failed to fetch|network error|load failed|timed? ?out/i.test(msg);
}

/** Söz `ms` içinde sonuçlanmazsa ağ hatası sayılır (işlem arkada sürer). */
export function withTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Request timed out')), ms);
    p.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

// ---- okuma önbelleği ----

interface Cached { status: number; headers: [string, string][]; body: string }

function cacheKey(url: string, method: string, headers: Headers) {
  // aynı adres farklı biçimde istenebilir (tek nesne / liste / sayım): Accept ve Prefer anahtara girer
  return `${CACHE_PREFIX}${method} ${url} ${headers.get('accept') ?? ''} ${headers.get('prefer') ?? ''}`;
}

function remember(key: string, value: Cached) {
  const s = store();
  if (!s) return;
  try {
    s.setItem(key, JSON.stringify(value));
    const index: string[] = JSON.parse(s.getItem(CACHE_INDEX) ?? '[]');
    const next = [...index.filter((k) => k !== key), key];
    for (const old of next.splice(0, Math.max(0, next.length - CACHE_MAX))) s.removeItem(old);
    s.setItem(CACHE_INDEX, JSON.stringify(next));
  } catch { /* depolama dolu ya da yok: önbelleksiz devam */ }
}

function recall(key: string): Cached | null {
  try { return JSON.parse(store()?.getItem(key) ?? 'null'); } catch { return null; }
}

/** Oturum kapanınca başka hesabın verisi görünmesin. */
export function clearOfflineData() {
  const s = store();
  if (!s) return;
  try {
    const index: string[] = JSON.parse(s.getItem(CACHE_INDEX) ?? '[]');
    index.forEach((k) => s.removeItem(k));
    s.removeItem(CACHE_INDEX);
    s.removeItem(QUEUE_KEY);
    s.removeItem(PLANS_KEY);
    s.removeItem('mvm.plansWarmed');
  } catch { /* yok say */ }
}

const KEEP_HEADERS = ['content-type', 'content-range'];

/** Supabase istemcisine verilen fetch: okumaları saklar, ağ yoksa saklananı döner. `blocked` istekler ağ yokmuş gibi işlenir. */
export async function cachingFetch(input: RequestInfo | URL, init?: RequestInit, blocked?: (url: string, headers: Headers) => boolean): Promise<Response> {
  // yazmalar ve dosya yüklemeleri doğrudan gider: Request kurmak gövdeyi (ör. fotoğraf) boşuna kopyalar
  if (init?.method && !/^(get|head)$/i.test(init.method)) {
    if (blocked?.(typeof input === 'object' && 'url' in input ? input.url : String(input), new Headers(init.headers))) throw new TypeError('Network request failed');
    return fetch(input, init);
  }
  const req = new Request(input, init);
  const method = req.method.toUpperCase();
  const cacheable = (method === 'GET' || method === 'HEAD') && req.url.includes('/rest/v1/');
  const stop = blocked?.(req.url, req.headers);
  if (!cacheable) {
    if (stop) throw new TypeError('Network request failed');
    return fetch(input, init);
  }
  const key = cacheKey(req.url, method, req.headers);
  try {
    if (stop) throw new TypeError('Network request failed');
    const res = await fetch(input, init);
    if (res.ok) {
      const body = method === 'HEAD' ? '' : await res.clone().text();
      remember(key, { status: res.status, headers: KEEP_HEADERS.flatMap((h) => (res.headers.get(h) ? [[h, res.headers.get(h)!] as [string, string]] : [])), body });
    }
    return res;
  } catch (e) {
    const c = recall(key);
    if (!c) throw e;
    return new Response(method === 'HEAD' ? null : c.body, { status: c.status, headers: c.headers });
  }
}

// ---- yazma kuyruğu ----

export type QueuedWrite =
  | { kind: 'tracker'; type: string; date: string; delta: number }
  | { kind: 'habit'; habitId: number; date: string; done: boolean };

export function queuedWrites(): QueuedWrite[] {
  try { return JSON.parse(store()?.getItem(QUEUE_KEY) ?? '[]'); } catch { return []; }
}

function saveQueue(q: QueuedWrite[]) {
  try { store()?.setItem(QUEUE_KEY, JSON.stringify(q)); } catch { /* yok say */ }
}

export function enqueueWrite(w: QueuedWrite) {
  const q = queuedWrites();
  // aynı görevin aynı günkü önceki işaretini son işaret geçersiz kılar
  const rest = w.kind === 'habit' ? q.filter((x) => !(x.kind === 'habit' && x.habitId === w.habitId && x.date === w.date)) : q;
  saveQueue([...rest, w]);
}

/** Kuyruktaki, henüz gönderilmemiş su/adım farkı. */
export function pendingTrackerDelta(type: string, date: string) {
  return queuedWrites().reduce((a, w) => (w.kind === 'tracker' && w.type === type && w.date === date ? a + w.delta : a), 0);
}

/** Kuyruktaki görev işareti (yoksa undefined). */
export function pendingHabit(habitId: number, date: string) {
  const w = queuedWrites().filter((x) => x.kind === 'habit' && x.habitId === habitId && x.date === date).at(-1);
  return w?.kind === 'habit' ? w.done : undefined;
}

let flushing = false;

/**
 * Kuyruğu sırayla gönderir; ağ hatasında durur (sonra yeniden denenir), başka hatada o yazmayı atar.
 * Gönderilen bir şey varsa true.
 */
export async function flushQueue(send: (w: QueuedWrite) => Promise<void>) {
  if (flushing) return false;
  flushing = true;
  let sent = false;
  try {
    for (let w = queuedWrites()[0]; w; w = queuedWrites()[0]) {
      try {
        await send(w);
        sent = true;
      } catch (e) {
        if (isNetworkError(e)) break;
        console.warn('Kuyruktaki yazma atıldı', e);
      }
      saveQueue(queuedWrites().slice(1));
    }
  } finally {
    flushing = false;
  }
  return sent;
}
