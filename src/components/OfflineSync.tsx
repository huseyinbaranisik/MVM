import { useEffect } from 'react';
import { AppState } from 'react-native';

import { notify } from '@/db/bus';
import { flushQueue, queuedWrites } from '@/db/offline';
import { sendHabitDone } from '@/db/repos/habits';
import { sendTrackerDelta } from '@/db/repos/trackers';

/** Görünmez: ağ yokken kuyruğa alınan su/adım/görev yazmalarını açılışta, uygulamaya dönünce ve 30 sn'de bir göndermeyi dener. */
export function OfflineSync() {
  useEffect(() => {
    const run = async () => {
      if (!queuedWrites().length) return;
      const sent = await flushQueue((w) => (w.kind === 'tracker'
        ? sendTrackerDelta(w.type, w.date, w.delta)
        : sendHabitDone(w.habitId, w.date, w.done)));
      if (sent) notify('daily_trackers', 'habit_logs');
    };
    run();
    const timer = setInterval(run, 30_000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') run(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  return null;
}
