// Su hatırlatıcısının saatleri; saf hesap.

/** Günün o saatine kadar hedefin ne kadarının içilmiş olması beklenir. */
export const WATER_SLOTS = [
  { hour: 11, share: 0.25 }, { hour: 14, share: 0.5 }, { hour: 17, share: 0.75 }, { hour: 20, share: 1 },
] as const;

/**
 * Kurulacak hatırlatmalar: bugün yalnızca hedefin gerisinde kalınan ilerideki saatler, yarın hepsi
 * (yarın su eklendikçe yeniden hesaplanır; uygulama hiç açılmazsa yarından sonra susar).
 * slot: bildirim kimliği; her hatırlatmanın yeri sabittir.
 */
export function waterReminders(now: Date, ml: number, goal: number): { slot: number; at: Date; remaining: number }[] {
  if (goal <= 0) return [];
  return [0, 1].flatMap((day) => WATER_SLOTS.flatMap(({ hour, share }, i) => {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hour);
    const drunk = day ? 0 : ml;
    return at > now && drunk < goal * share ? [{ slot: day * WATER_SLOTS.length + i, at, remaining: goal - drunk }] : [];
  }));
}
