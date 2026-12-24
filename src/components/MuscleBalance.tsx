import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { BodyMap } from '@/components/BodyMap';
import { Skeleton } from '@/components/ui/Skeleton';
import { muscles, regions } from '@/data/muscleMap';
import { getCatalog } from '@/db/repos/exercises';
import { must, supabase } from '@/db/supabase';
import { useDb } from '@/db/useDb';
import { t } from '@/i18n';
import type { DateStr } from '@/services/dates';
import { balanceLevel, GOOD_SETS, weeklySetsByRegion, type BalanceLevel } from '@/services/muscleBalance';
import { fmtDec } from '@/services/units';
import { colors, radius, spacing, type } from '@/theme';

const regionOf = new Map(muscles.map((m) => [m.id, m.regionId]));
const toRegions = (ids: string[]) => ids.flatMap((m) => regionOf.get(m) ?? []);
const COLOR: Record<BalanceLevel, string> = { none: colors.muscleTones[1], low: colors.ice, good: colors.success, high: colors.warning };
const LABEL: Record<BalanceLevel, string> = { none: t('Hiç'), low: t('Az'), good: t('İyi'), high: t('Çok') };

async function getBalance(from: DateStr, to: DateStr) {
  const [rows, catalog] = await Promise.all([
    supabase.from('workout_sessions').select('date, session_sets(exercise_id)').eq('status', 'done').gte('date', from).lte('date', to),
    getCatalog(),
  ]);
  const sessions = (must(rows) as unknown as { date: DateStr; session_sets: { exercise_id: string }[] }[])
    .map((s) => ({ date: s.date, exerciseIds: s.session_sets.map((x) => x.exercise_id) }));
  return weeklySetsByRegion(sessions, (id) => {
    const e = catalog.byId.get(id);
    return { primary: toRegions(e?.primary ?? []), secondary: toRegions(e?.secondary ?? []) };
  }, to);
}

/** Seçili aralıkta hangi kasın haftada kaç set çalıştığı: renkli vücut haritası ve azdan çoğa liste. */
export function MuscleBalance({ from, to }: { from: DateStr; to: DateStr }) {
  const { width } = useWindowDimensions();
  const data = useDb(() => getBalance(from, to), [from, to], ['workout_sessions', 'session_sets', 'user_exercises']);
  if (!data) return <Skeleton height={320} />;

  const tones = new Map(regions.map((r) => [r.id, COLOR[balanceLevel(data.get(r.id) ?? 0)]]));
  // aynı adlı bölgeler (ön ve arka ön kol) listede tek satır
  const byName = new Map<string, number>();
  for (const r of regions) byName.set(r.nameTr, Math.max(byName.get(r.nameTr) ?? 0, data.get(r.id) ?? 0));
  const list = [...byName].sort((a, b) => a[1] - b[1]);
  const max = Math.max(GOOD_SETS.max, ...byName.values());
  const mapWidth = Math.min(150, (width - spacing.lg * 4 - spacing.md) / 2);

  return (
    <View style={styles.card}>
      <Text style={type.subtitle}>{t('Kas dengesi')}</Text>
      {data.size ? (
        <>
          <View style={styles.maps}>
            <BodyMap side="front" mode="region" width={mapWidth} tones={tones} />
            <BodyMap side="back" mode="region" width={mapWidth} tones={tones} />
          </View>
          <View style={styles.legend}>
            {(['none', 'low', 'good', 'high'] as const).map((l) => (
              <View key={l} style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: COLOR[l] }]} />
                <Text style={type.caption}>{LABEL[l]}</Text>
              </View>
            ))}
          </View>
          <Text style={type.caption}>{t('Haftalık ortalama set. Kas başına {min}–{max} set iyi bir aralık; yardımcı kas yarım set sayılır.', { min: GOOD_SETS.min, max: GOOD_SETS.max })}</Text>
          {list.map(([name, sets]) => {
            const level = balanceLevel(sets);
            return (
              <View key={name} style={styles.row} accessible accessibilityLabel={`${name}: ${fmtDec(sets)}, ${LABEL[level]}`}>
                <Text style={[type.body, styles.name]} numberOfLines={1}>{name}</Text>
                <View style={styles.track}><View style={[styles.fill, { width: `${(sets / max) * 100}%`, backgroundColor: COLOR[level] }]} /></View>
                <Text style={[type.caption, styles.value]}>{fmtDec(sets)}</Text>
              </View>
            );
          })}
        </>
      ) : <Text style={type.caption}>{t('Bu aralıkta bitmiş antrenman yok.')}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  maps: { flexDirection: 'row', justifyContent: 'center', gap: spacing.md },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: spacing.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { width: 96 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.background },
  fill: { height: 8, borderRadius: 4 },
  value: { width: 36, textAlign: 'right' },
});
