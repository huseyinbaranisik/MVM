// Anahtarın süresi dolmuşken ağ yoksa: oturum korunur, okumalar önbellekten gelir, yazmalar ağ hatası verir.
jest.mock('expo-sqlite/localStorage/install', () => ({}));
jest.mock('react-native-url-polyfill/auto', () => ({}));

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  },
});

const KEY = 'sb-demo-auth-token';
const session = (expiresIn: number, token: string) => ({
  access_token: token, refresh_token: 'r1', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + expiresIn,
  user: { id: 'u1', email: 'a@b.c', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('süresi dolmuş anahtar', () => {
  const sent: { url: string; auth: string | null }[] = [];
  let online = true;
  let rejectRefresh = false;
  let db: typeof import('../supabase');
  let offline: typeof import('../offline');

  beforeAll(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://demo.supabase.co';
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_x';
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!online) throw new TypeError('Network request failed');
      const url = String(input);
      sent.push({ url, auth: new Headers(init?.headers).get('authorization') });
      if (url.includes('/token')) return rejectRefresh ? json({ code: 'refresh_token_not_found', message: 'x' }, 400) : json(session(3600, 'new'));
      return json([{ key: 'k' }]);
    }) as typeof fetch;
    mem.set(KEY, JSON.stringify(session(3600, 'old')));
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- ortam değişkenleri ve sahte fetch önce kurulmalı
    db = require('../supabase');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    offline = require('../offline');
  });
  afterAll(() => { db.supabase.auth.stopAutoRefresh(); });

  it('ağ yokken kısa sürede saklanan oturumu ve veriyi döner', async () => {
    const read = () => db.supabase.from('settings').select('key');
    expect((await read()).data).toEqual([{ key: 'k' }]);

    mem.set(KEY, JSON.stringify(session(-600, 'old')));
    online = false;
    const from = Date.now();
    expect((await db.supabase.auth.getSession()).data.session?.user.id).toBe('u1');
    expect((await read()).data).toEqual([{ key: 'k' }]);
    const w = await db.supabase.from('settings').insert({ key: 'x' });
    expect(offline.isNetworkError(w.error)).toBe(true);
    expect(Date.now() - from).toBeLessThan(8000);
  }, 15_000);

  it('ağ gelince anahtar yenilenir; anahtarsız istek hiç gönderilmez', async () => {
    online = true;
    await db.supabase.auth.refreshSession({ refresh_token: 'r1' });
    await db.supabase.from('settings').select('key');
    expect(sent.at(-1)?.auth).toBe('Bearer new');
    expect(sent.filter((x) => x.url.includes('/rest/')).every((x) => x.auth === 'Bearer old' || x.auth === 'Bearer new')).toBe(true);
  }, 40_000);

  it('sunucu oturumu reddederse gerçekten çıkış yapılır', async () => {
    rejectRefresh = true;
    mem.set(KEY, JSON.stringify({ ...session(-600, 'old'), refresh_token: 'r2' }));
    expect((await db.supabase.auth.getSession()).data.session).toBeNull();
  }, 15_000);
});
