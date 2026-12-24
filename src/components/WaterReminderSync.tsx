import { useEffect } from 'react';
import { AppState } from 'react-native';

import { subscribe } from '@/db/bus';
import { syncWaterReminders } from '@/services/waterReminderSync';

const TABLES = ['*', 'daily_trackers', 'tracker_settings', 'settings'];

/** Görünmez: su, hedef ya da ayar değişince ve uygulamaya dönünce su hatırlatmalarını yeniden kurar. */
export function WaterReminderSync() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = () => { // art arda bardak eklenirken bir kez
      if (timer) clearTimeout(timer);
      timer = setTimeout(syncWaterReminders, 1500);
    };
    later();
    const unsub = subscribe((tables) => { if (TABLES.some((x) => tables.has(x))) later(); });
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') later(); });
    return () => { unsub(); sub.remove(); if (timer) clearTimeout(timer); };
  }, []);
  return null;
}
