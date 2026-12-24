import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { t } from '@/i18n';
import { monthCells } from '@/services/calendar';
import { formatLongTR, MONTHS_TR, today, WEEKDAYS_SHORT_TR, type DateStr } from '@/services/dates';
import { colors, spacing, type } from '@/theme';

const pad = (n: number) => String(n).padStart(2, '0');

/** Ay takviminden gün seçtirir; gelecek günler seçilemez. Her açılışta seçili günün ayından başlasın diye `key` ile kurulmalı. */
export function DateSheet({ visible, value, onPick, onClose }: {
  visible: boolean; value: DateStr; onPick: (d: DateStr) => void; onClose: () => void;
}) {
  const now = today();
  const [month, setMonth] = useState(value.slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  };
  const last = month >= now.slice(0, 7);

  return (
    <Sheet visible={visible} onClose={onClose} title={t('Tarihi değiştir')}>
      <View style={styles.head}>
        <Pressable onPress={() => shift(-1)} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Önceki ay')}>
          <Icon name="chevron_left" />
        </Pressable>
        <Text style={type.subtitle}>{MONTHS_TR[m - 1]} {y}</Text>
        <Pressable onPress={() => shift(1)} disabled={last} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Sonraki ay')}>
          <Icon name="chevron_right" color={last ? colors.divider : colors.textPrimary} />
        </Pressable>
      </View>
      <View style={styles.grid}>
        {WEEKDAYS_SHORT_TR.map((w) => <View key={w} style={styles.cell}><Text style={type.caption}>{w}</Text></View>)}
        {monthCells(month).map((d, i) => (d ? (
          <Pressable key={d} style={styles.cell} onPress={() => onPick(d)} disabled={d > now}
            accessibilityRole="button" accessibilityState={{ selected: d === value, disabled: d > now }} accessibilityLabel={formatLongTR(d)}>
            <View style={[styles.day, { backgroundColor: d === value ? colors.primary : 'transparent' }]}>
              <Text style={[type.body, d === value && styles.on, d > now && styles.off]}>{Number(d.slice(8))}</Text>
            </View>
          </Pressable>
        ) : <View key={`e${i}`} style={styles.cell} />))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 48, alignItems: 'center', justifyContent: 'center' },
  day: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  on: { color: colors.onPrimary, fontWeight: '700' },
  off: { opacity: 0.35 },
});
