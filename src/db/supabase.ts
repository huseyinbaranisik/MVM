import 'expo-sqlite/localStorage/install'; // oturumun saklandığı localStorage (Supabase'in Expo önerisi)
import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

import { notify } from '@/db/bus';
import { cachingFetch, withTimeout } from '@/db/offline';
import { AUTH_STORAGE_KEY, storedSession, tokenExpired } from '@/db/storedSession';

const KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

/**
 * Oturum açıkken geçerli anahtar yoksa istek gönderilmez, ağ yokmuş gibi davranılır: anahtarsız istek satır güvenliği
 * yüzünden "boş liste" döner (ekran boşalır, önbellek ezilir), yazmalar da reddedilip kuyruktan atılırdı.
 */
function lacksToken(url: string, headers: Headers) {
  const s = storedSession();
  if (!s || url.includes('/auth/v1/')) return false;
  const bearer = headers.get('authorization');
  return bearer === `Bearer ${KEY}` || (bearer === `Bearer ${s.access_token}` && tokenExpired(s));
}

export const supabase = createClient(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '', KEY, {
  auth: { storage: localStorage, storageKey: AUTH_STORAGE_KEY, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  // ağ yokken son okumalar gösterilir (src/db/offline.ts)
  global: { fetch: (input, init) => cachingFetch(input, init, lacksToken) },
});

// Anahtar 1 saatte dolar; ağ yokken kütüphane yenilemeyi ~25 sn dener ve oturum yok der. Kısa bekleyip saklanan oturumu döneriz:
// uygulama giriş ekranına düşmez, istekler lacksToken ile hemen önbelleğe/kuyruğa gider. Yenileme arkada sürer.
const REFRESH_WAIT = 3000;
const RETRY_AFTER = 15_000;
const realGetSession = supabase.auth.getSession.bind(supabase.auth);
let skipWaitUntil = 0;
let servedExpired = false;
supabase.auth.getSession = async () => {
  const s = storedSession();
  if (!s || !tokenExpired(s, 90_000)) return realGetSession();
  const real = await withTimeout(realGetSession(), Date.now() < skipWaitUntil ? 50 : REFRESH_WAIT).catch(() => null);
  if (real?.data.session) return real;
  const still = storedSession(); // sunucu oturumu reddettiyse kütüphane kaydı silmiştir: gerçekten çıkış yapılmış
  if (!still) return { data: { session: null }, error: null };
  if (tokenExpired(still)) {
    if (Date.now() >= skipWaitUntil) skipWaitUntil = Date.now() + RETRY_AFTER;
    servedExpired = true;
  }
  return { data: { session: still }, error: null };
};

supabase.auth.onAuthStateChange((e) => {
  if (e !== 'TOKEN_REFRESHED' && e !== 'SIGNED_IN') return;
  skipWaitUntil = 0;
  if (!servedExpired) return;
  servedExpired = false;
  setTimeout(() => notify('*'), 0); // bu sırada önbellekten gösterilenleri tazele
});

// Uygulama ön plandayken oturum anahtarını yenile, arka plandayken dur (Supabase RN önerisi).
AppState.addEventListener('change', (s) => {
  if (s === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

/** Supabase yanıtındaki hatayı fırlatır, veriyi döner (hata yoksa liste/single verisi null olmaz). */
export function must<T>(r: { data: T; error: unknown }): NonNullable<T> {
  if (r.error) throw r.error;
  return r.data as NonNullable<T>;
}

/** maybeSingle() için: kayıt yoksa null. */
export function maybe<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}
