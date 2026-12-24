// Cihazda saklanan Supabase oturumunu ağa çıkmadan okur (supabase.ts ile aynı anahtar).
import type { Session } from '@supabase/supabase-js';

/** supabase-js'in varsayılan anahtarıyla aynı: değişirse mevcut kullanıcıların oturumu kapanır. */
export const AUTH_STORAGE_KEY = `sb-${/^https?:\/\/([^.]+)/.exec(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '')?.[1] ?? 'local'}-auth-token`;

export function storedSession(): Session | null {
  try {
    const s = JSON.parse(globalThis.localStorage?.getItem(AUTH_STORAGE_KEY) ?? 'null') as Session | null;
    return s?.user?.id && s.access_token && s.refresh_token ? s : null;
  } catch {
    return null;
  }
}

/** Anahtarın süresi `marginMs` içinde doluyor mu? */
export const tokenExpired = (s: Pick<Session, 'expires_at'>, marginMs = 0) => (s.expires_at ?? Infinity) * 1000 - Date.now() < marginMs;
