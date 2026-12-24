import { getSetting } from '@/db/repos/settings';
import { getTrackerSettings, getTrackerValue } from '@/db/repos/trackers';
import { t } from '@/i18n';
import { today } from '@/services/dates';
import { cancelReminder, scheduleAt } from '@/services/notifications';
import { fmtInt } from '@/services/units';
import { WATER_SLOTS, waterReminders } from '@/services/waterReminder';

const id = (slot: number) => `water-reminder-${slot}`;
let last = '';
let queue: Promise<void> = Promise.resolve();

export async function cancelWaterReminders() {
  last = '';
  await Promise.all(Array.from({ length: WATER_SLOTS.length * 2 }, (_, i) => cancelReminder(id(i))));
}

async function run() {
  const [n, value, s] = await Promise.all([getSetting('notifications'), getTrackerValue('water', today()), getTrackerSettings('water')]);
  const goal = n.waterReminder ? s?.goal ?? 0 : 0;
  // adım yazmaları da aynı tabloyu tetikler: su değişmediyse bildirimleri yeniden kurma
  const state = `${today()}|${goal}|${value}`;
  if (state === last) return;
  const plan = new Map(waterReminders(new Date(), value, goal).map((r) => [r.slot, r]));
  for (let slot = 0; slot < WATER_SLOTS.length * 2; slot++) {
    const r = plan.get(slot);
    if (r) await scheduleAt(id(slot), r.at, t('Su içme vakti 💧'), t('Bugünkü hedefin için {n} ml daha içmelisin.', { n: fmtInt(r.remaining) }));
    else await cancelReminder(id(slot));
  }
  last = state;
}

/** Su miktarına göre hatırlatmaları yeniden kurar; çağrılar sıraya girer. Uygulamadan ve widget'tan çağrılır. */
export function syncWaterReminders() {
  queue = queue.then(run).catch((e) => console.warn('Su hatırlatıcısı kurulamadı', e));
  return queue;
}
