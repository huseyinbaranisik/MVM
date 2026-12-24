import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackHeader } from '@/components/exercise';
import { Icon } from '@/components/Icon';
import { savedChartKind, StatChart } from '@/components/StatChart';
import { NumberPrompt } from '@/components/ui/NumberPrompt';
import { confirm, toast } from '@/components/ui/overlays';
import { LoadingScreen } from '@/components/ui/Skeleton';
import { BODY_PARTS, deleteMeasurement, getBodyParts, saveMeasurement, type BodyPart } from '@/db/repos/measurements';
import { useDb } from '@/db/useDb';
import { t } from '@/i18n';
import { formatLongTR, today } from '@/services/dates';
import { fmtDec } from '@/services/units';
import { colors, spacing, type } from '@/theme';

const NAMES: Record<BodyPart, string> = {
  waist: t('Bel'), chest: t('Göğüs çevresi'), arm: t('Kol'), thigh: t('Üst bacak'), hip: t('Kalça çevresi'),
};
const TONES: Record<BodyPart, string> = {
  waist: colors.primaryLight, chest: colors.accent, arm: colors.success, thigh: colors.ice, hip: colors.warning,
};
const RECENT = 3;

/** Vücut ölçüleri (cm): her bölge için grafik, günde bir kayıt ve son kayıtlar. */
export default function MeasurementsScreen() {
  const insets = useSafeAreaInsets();
  const data = useDb(getBodyParts, [], ['body_measurements']);
  const [prompt, setPrompt] = useState<BodyPart | null>(null);
  const [kind] = useState(savedChartKind);
  if (!data) return <LoadingScreen blocks={[60, 220, 220]} />;

  const save = async (part: BodyPart, v: number) => {
    try { await saveMeasurement(part, Math.round(v * 10) / 10, today()); } catch { toast(t('Kaydedilemedi, bağlantını kontrol et.')); }
  };
  const remove = async (id: number, label: string) => {
    if (!(await confirm({ title: t('Kayıt silinsin mi?'), message: label, confirmLabel: t('Sil'), destructive: true }))) return;
    try { await deleteMeasurement(id); } catch { toast(t('Kaydedilemedi, bağlantını kontrol et.')); }
  };

  return (
    <View style={styles.safe}>
      <BackHeader title={t('Vücut ölçüleri')} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Text style={type.caption}>{t('Karşılaştırma doğru olsun diye hep aynı yerden, mümkünse sabah ölç.')}</Text>
        {BODY_PARTS.map((part) => (
          <StatChart key={part} kind={kind} title={NAMES[part]} unit="cm" digits={1} points={data[part]} color={TONES[part]} height={110}
            right={(
              <Pressable onPress={() => setPrompt(part)} hitSlop={10} style={styles.add} accessibilityRole="button"
                accessibilityLabel={t('{name} ekle', { name: NAMES[part] })}>
                <Icon name="add" size={22} color={colors.onPrimary} />
              </Pressable>
            )}>
            {data[part].slice(-RECENT).reverse().map((m) => {
              const label = `${formatLongTR(m.date)} · ${fmtDec(m.value)} cm`;
              return (
                <Pressable key={m.id} style={styles.record} onLongPress={() => remove(m.id, label)}
                  accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t('Silmek için basılı tut')}>
                  <Text style={[type.body, styles.flex]}>{formatLongTR(m.date)}</Text>
                  <Text style={type.subtitle}>{fmtDec(m.value)} cm</Text>
                </Pressable>
              );
            })}
          </StatChart>
        ))}
      </ScrollView>
      {BODY_PARTS.map((part) => (
        <NumberPrompt key={part} visible={prompt === part} onClose={() => setPrompt(null)} title={NAMES[part]} suffix="cm" min={9}
          initial={data[part].at(-1)?.value} onSubmit={(v) => save(part, v)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  flex: { flex: 1 },
  add: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  record: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
});
