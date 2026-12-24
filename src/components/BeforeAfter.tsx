import { useMemo } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { Icon } from '@/components/Icon';
import { PhotoImage } from '@/components/PhotoImage';
import type { ProgressPhoto } from '@/db/repos/progressPhotos';
import { t } from '@/i18n';
import { colors, radius, spacing } from '@/theme';

const HANDLE = 44;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** İki fotoğraf üst üste: ortadaki çizgi sürüklendikçe solda önceki, sağda sonraki görünür. */
export function BeforeAfter({ before, after, width, height }: { before: ProgressPhoto; after: ProgressPhoto; width: number; height: number }) {
  const ratio = useSharedValue(0.5);
  const start = useSharedValue(0.5);

  const pan = useMemo(() => PanResponder.create({
    // yalnızca yatay sürükleme: dikey kaydırma sayfada kalır
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.set(ratio.get()); },
    onPanResponderMove: (_, g) => { ratio.set(clamp(start.get() + g.dx / width)); },
  }), [ratio, start, width]);

  const clip = useAnimatedStyle(() => ({ width: ratio.get() * width }));
  const line = useAnimatedStyle(() => ({ transform: [{ translateX: ratio.get() * width - HANDLE / 2 }] }));

  return (
    <View style={[styles.box, { width, height }]} {...pan.panHandlers}
      accessible accessibilityRole="adjustable" accessibilityLabel={t('Önce ve sonra karşılaştırması')}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => ratio.set(clamp(ratio.get() + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1)))}>
      <PhotoImage photo={after} style={{ width, height }} />
      <Animated.View style={[styles.clip, { height }, clip]}>
        <PhotoImage photo={before} style={{ width, height }} />
      </Animated.View>
      <Text style={[styles.tag, styles.left]}>{t('Önce')}</Text>
      <Text style={[styles.tag, styles.right]}>{t('Sonra')}</Text>
      <Animated.View style={[styles.line, line]} pointerEvents="none">
        <View style={styles.bar} />
        <View style={styles.handle}><Icon name="compare_arrows" size={24} color={colors.onPrimary} /></View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface },
  clip: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  line: { position: 'absolute', top: 0, bottom: 0, left: 0, width: HANDLE, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', top: 0, bottom: 0, width: 3, backgroundColor: colors.primary },
  handle: { width: HANDLE, height: HANDLE, borderRadius: HANDLE / 2, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  tag: {
    position: 'absolute', top: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.pill, overflow: 'hidden',
    backgroundColor: colors.primary, color: colors.onPrimary, fontSize: 13, fontWeight: '700',
  },
  left: { left: spacing.md },
  right: { right: spacing.md },
});
