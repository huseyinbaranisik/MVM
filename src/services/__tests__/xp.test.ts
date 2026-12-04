import { cumulativeXp, dailyXp, freezesBetween, levelFromXp, levelReward, rankOf, streakXp, totalXp, xpForLevel } from '../xp';

describe('günlük XP', () => {
  const events = {
    workoutDates: ['2026-11-01', '2026-11-03'], setDates: ['2026-11-01', '2026-11-01', '2026-11-03'],
    habitDates: ['2026-11-02'], waterDays: ['2026-11-02'], stepDays: ['2026-11-03'],
    streak: [
      { date: '2026-11-01', status: 'completed' as const }, { date: '2026-11-02', status: 'completed' as const },
      { date: '2026-11-03', status: 'missed' as const },
    ],
  };
  it('günlere dağıtılan XP toplamı totalXp ile aynı', () => {
    const daily = dailyXp(events);
    const sum = [...daily.values()].reduce((a, v) => a + v, 0);
    expect(sum).toBe(totalXp({
      workouts: 2, sets: 3, habitLogs: 1, waterDays: 1, stepDays: 1, streak: events.streak.map((s) => s.status),
    }));
  });
  it('birikim aralık öncesini de sayar ve azalmaz', () => {
    const daily = dailyXp(events);
    const pts = cumulativeXp(daily, ['2026-11-02', '2026-11-03', '2026-11-04']);
    expect(pts[0].value).toBe((daily.get('2026-11-01') ?? 0) + (daily.get('2026-11-02') ?? 0));
    expect(pts[2].value).toBe([...daily.values()].reduce((a, v) => a + v, 0));
    expect(pts[1].value).toBeLessThanOrEqual(pts[2].value);
  });
});

describe('XP', () => {
  it('seviye eşikleri', () => {
    expect(levelFromXp(0)).toMatchObject({ level: 1, intoLevel: 0, needed: 100, rank: 'Çaylak' });
    expect(levelFromXp(99)).toMatchObject({ level: 1, intoLevel: 99 });
    expect(levelFromXp(100)).toMatchObject({ level: 2, intoLevel: 0, needed: 150 });
    expect(levelFromXp(250)).toMatchObject({ level: 3, intoLevel: 0, needed: 200 });
    expect(levelFromXp(-5).level).toBe(1);
  });

  it('rank aralıkları', () => {
    expect(rankOf(4)).toBe('Çaylak');
    expect(rankOf(5)).toBe('Demir');
    expect(rankOf(29)).toBe('Altın');
    expect(rankOf(30)).toBe('Platin');
    expect(rankOf(99)).toBe('Efsane');
  });

  it('seri XP: artan, tavanlı; dondurma korur, kaçırma sıfırlar', () => {
    expect(streakXp(['completed', 'completed', 'completed'])).toBe(5 + 10 + 15);
    expect(streakXp(Array(12).fill('completed'))).toBe(5 * 55 + 50 * 2);
    expect(streakXp(['completed', 'frozen', 'completed'])).toBe(5 + 10);
    expect(streakXp(['completed', 'missed', 'completed'])).toBe(5 + 5);
  });

  it('seviye ödülleri ve eşik XP', () => {
    expect(levelReward(1)).toBeNull();
    expect(levelReward(2)).toBeNull();
    expect(levelReward(4)).toEqual({ kind: 'freeze' });
    expect(levelReward(20)).toMatchObject({ kind: 'rank', name: 'Altın' });
    expect(freezesBetween(1, 3)).toBe(0);
    expect(freezesBetween(3, 8)).toBe(2);
    expect(freezesBetween(16, 24)).toBe(1); // 20 rank seviyesi, 24 dondurma
    expect(levelReward(5)).toMatchObject({ kind: 'rank', name: 'Demir' });
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(3)).toBe(250);
    expect(levelFromXp(xpForLevel(12)).level).toBe(12);
  });

  it('antrenman bonusu', () => {
    expect(totalXp({ workouts: 2, sets: 0, habitLogs: 0, waterDays: 0, stepDays: 0, streak: [] })).toBe(100);
  });

  it('toplam', () => {
    expect(totalXp({ sets: 3, habitLogs: 2, waterDays: 1, stepDays: 1, streak: ['completed'] })).toBe(30 + 10 + 10 + 10 + 5);
  });
});
