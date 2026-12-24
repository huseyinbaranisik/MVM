import { useEffect } from 'react';
import { AppState } from 'react-native';

import { notify } from '@/db/bus';
import { flushQueue, queuedWrites } from '@/db/offline';
import { sendHabitDone } from '@/db/repos/habits';
import { pushWorkouts } from '@/db/repos/sessions';
import { sendTrackerDelta } from '@/db/repos/trackers';
import { warmWorkoutPlans } from '@/db/repos/workoutPlan';

/**
 * Görünmez: ağ yokken biriken antrenman, su, adım ve görev yazmalarını açılışta, uygulamaya dönünce ve 30 sn'de bir
 * göndermeyi dener. Açılışta yaklaşan antrenmanların planını da telefona indirir.
 */
export function OfflineSync() {
  useEffect(() => {
    const run = async () => {
      await pushWorkouts();
      if (!queuedWrites().length) return;
      const sent = await flushQueue((w) => (w.kind === 'tracker'
        ? sendTrackerDelta(w.type, w.date, w.delta)
        : sendHabitDone(w.habitId, w.date, w.done)));
      if (sent) notify('daily_trackers', 'habit_logs');
    };
    const warm = () => { warmWorkoutPlans().catch(() => {}); }; // ağ yoksa bir sonraki açılışta denenir
    run();
    warm();
    const timer = setInterval(run, 30_000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') { run(); warm(); } });
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  return null;
}
