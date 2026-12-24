import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BeforeAfter } from '@/components/BeforeAfter';
import { DateSheet } from '@/components/DateSheet';
import { BackHeader } from '@/components/exercise';
import { Icon } from '@/components/Icon';
import { PhotoImage } from '@/components/PhotoImage';
import { confirm, toast } from '@/components/ui/overlays';
import { PillButton, SegmentedControl } from '@/components/ui/PillButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Sheet, SheetRow } from '@/components/ui/Sheet';
import { LoadingScreen } from '@/components/ui/Skeleton';
import { getMeasurements, type Measurement } from '@/db/repos/measurements';
import { addProgressPhotos, deleteProgressPhoto, getProgressPhotos, setProgressPhotoDate, type ProgressPhoto } from '@/db/repos/progressPhotos';
import { useDb } from '@/db/useDb';
import { t } from '@/i18n';
import { diffDays, formatLongTR, MONTHS_TR, type DateStr } from '@/services/dates';
import { galleryRows, weightNear } from '@/services/progressPhotos';
import { fmtDec } from '@/services/units';
import { colors, radius, spacing, type } from '@/theme';

type Mode = 'gallery' | 'daily' | 'compare';
const COLUMNS = 3;
const PHOTO_RATIO = 4 / 3; // dikey fotoğraf
const longDate = (d: DateStr) => `${formatLongTR(d)} ${d.slice(0, 4)}`;

/** Kişiye özel ilerleme fotoğrafları: aylara göre galeri, gün gün gezinme ve önce/sonra karşılaştırma. */
export default function ProgressPhotosScreen() {
  const data = useDb(async () => {
    const [photos, weights] = await Promise.all([getProgressPhotos(), getMeasurements('weight')]);
    return { photos, weights };
  }, [], ['progress_photos', 'body_measurements']);
  const [mode, setMode] = useState<Mode>('gallery');
  const [current, setCurrent] = useState<number | null>(null); // gün gün görünümünde açık fotoğraf
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const add = async (from: 'camera' | 'library') => {
    setAdding(false);
    try {
      const r = await addProgressPhotos(from, () => setBusy(true));
      if (r.denied) toast(t('Kamera izni verilmedi'));
      else if (r.failed) toast(t('{n} fotoğraf yüklenemedi', { n: r.failed }));
      else if (r.added) toast(t('{n} fotoğraf eklendi', { n: r.added }));
    } catch (e) {
      console.warn('Fotoğraf eklenemedi', e);
      toast(t('Fotoğraf yüklenemedi'));
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <LoadingScreen blocks={[60, 420, 90]} />;
  const { photos, weights } = data;

  return (
    <View style={styles.safe}>
      <BackHeader title={t('İlerleme fotoğrafları')} right={busy ? <ActivityIndicator color={colors.accent} accessibilityLabel={t('Yükleniyor')} /> : (
        <Pressable onPress={() => setAdding(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Fotoğraf ekle')}>
          <Icon name="add_a_photo" />
        </Pressable>
      )} />
      {photos.length ? (
        <>
          <View style={styles.modes}>
            <SegmentedControl<Mode>
              options={[{ value: 'gallery', label: t('Galeri') }, { value: 'daily', label: t('Gün gün') }, { value: 'compare', label: t('Önce / Sonra') }]}
              value={mode} onChange={setMode} />
          </View>
          {mode === 'gallery' ? <Gallery photos={photos} onOpen={(id) => { setCurrent(id); setMode('daily'); }} />
            : mode === 'daily' ? <Daily photos={photos} weights={weights} current={current} onCurrent={setCurrent} />
            : <Compare photos={photos} weights={weights} />}
        </>
      ) : (
        <View style={styles.empty}>
          <Icon name="photo_library" size={56} color={colors.textSecondary} />
          <Text style={[type.title, styles.center]}>{t('Henüz fotoğraf yok')}</Text>
          <Text style={[type.caption, styles.center]}>{t('Fotoğraflarını yalnızca sen görebilirsin.')}</Text>
          <PillButton label={busy ? t('Yükleniyor') : t('Fotoğraf ekle')} variant="primary" disabled={busy} onPress={() => setAdding(true)} style={styles.cta} />
        </View>
      )}

      <Sheet visible={adding} onClose={() => setAdding(false)} title={t('Fotoğraf ekle')}>
        <SheetRow label={t('Fotoğraf çek')} onPress={() => add('camera')} />
        <SheetRow label={t('Galeriden seç')} onPress={() => add('library')} />
        <Text style={type.caption}>{t('Galeriden seçtiklerin çekildikleri güne eklenir. Tarih bilgisi yoksa bugüne eklenir, sonra değiştirebilirsin.')}</Text>
      </Sheet>
    </View>
  );
}

function Gallery({ photos, onOpen }: { photos: ProgressPhoto[]; onOpen: (id: number) => void }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const size = (width - spacing.lg * 2 - spacing.xs * (COLUMNS - 1)) / COLUMNS;
  return (
    <FlatList
      data={galleryRows(photos, COLUMNS)}
      keyExtractor={(r) => (r.kind === 'month' ? r.month : r.key)}
      contentContainerStyle={[styles.gallery, { paddingBottom: insets.bottom + spacing.xl }]}
      renderItem={({ item }) => (item.kind === 'month' ? (
        <Text style={[type.subtitle, styles.month]}>{MONTHS_TR[Number(item.month.slice(5)) - 1]} {item.month.slice(0, 4)}</Text>
      ) : (
        <View style={styles.photoRow}>
          {item.photos.map((p) => (
            <Pressable key={p.id} onPress={() => onOpen(p.id)} accessibilityRole="imagebutton" accessibilityLabel={longDate(p.date)}>
              <PhotoImage photo={p} style={[styles.thumb, { width: size, height: size * PHOTO_RATIO }]} />
              <Text style={styles.dayTag}>{Number(p.date.slice(8))}</Text>
            </Pressable>
          ))}
        </View>
      ))}
    />
  );
}

/** Tam ekran, sağa sola kaydırarak gün gün gezinme. */
function Daily({ photos, weights, current, onCurrent }: {
  photos: ProgressPhoto[]; weights: Measurement[]; current: number | null; onCurrent: (id: number) => void;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<ProgressPhoto>>(null);
  const [height, setHeight] = useState(0);
  const [dating, setDating] = useState(false);
  const found = photos.findIndex((p) => p.id === current);
  const index = found === -1 ? photos.length - 1 : found;
  const p = photos[index];
  const weight = weightNear(weights, p.date);
  const go = (i: number) => {
    list.current?.scrollToIndex({ index: i, animated: true });
    onCurrent(photos[i].id);
  };

  const remove = async () => {
    if (!(await confirm({ title: t('Fotoğraf silinsin mi?'), message: t('Bu geri alınamaz.'), confirmLabel: t('Sil'), destructive: true }))) return;
    const next = photos[index + 1] ?? photos[index - 1];
    try {
      await deleteProgressPhoto(p);
      if (next) onCurrent(next.id);
    } catch { toast(t('Fotoğraf silinemedi')); }
  };
  const changeDate = async (date: DateStr) => {
    setDating(false);
    if (date === p.date) return;
    onCurrent(p.id); // sıralama değişse de aynı fotoğraf açık kalsın
    try { await setProgressPhotoDate(p.id, date); } catch { toast(t('Kaydedilemedi, bağlantını kontrol et.')); }
  };

  return (
    <View style={[styles.flex, { paddingBottom: insets.bottom + spacing.md }]}>
      <View style={styles.flex} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        {height ? (
          <FlatList
            // liste değişince (silme, tarih) doğru fotoğraftan yeniden kurulur
            key={photos.map((x) => x.id).join()}
            ref={list} data={photos} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
            keyExtractor={(x) => String(x.id)} initialScrollIndex={index} initialNumToRender={1} windowSize={3}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            onMomentumScrollEnd={(e) => {
              const at = photos[Math.round(e.nativeEvent.contentOffset.x / width)];
              if (at) onCurrent(at.id);
            }}
            renderItem={({ item }) => <PhotoImage photo={item} fit="contain" style={{ width, height }} />}
          />
        ) : null}
      </View>
      <View style={styles.dayRow}>
        <Pressable onPress={() => go(index - 1)} disabled={index === 0} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Önceki fotoğraf')}>
          <Icon name="chevron_left" size={32} color={index === 0 ? colors.divider : colors.textPrimary} />
        </Pressable>
        <View style={styles.dayInfo}>
          <Text style={[type.subtitle, styles.center]}>{longDate(p.date)}</Text>
          <Text style={type.caption}>
            {[t('{n}. gün', { n: diffDays(p.date, photos[0].date) + 1 }), weight != null ? `${fmtDec(weight)} kg` : null, `${index + 1} / ${photos.length}`].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Pressable onPress={() => go(index + 1)} disabled={index === photos.length - 1} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Sonraki fotoğraf')}>
          <Icon name="chevron_right" size={32} color={index === photos.length - 1 ? colors.divider : colors.textPrimary} />
        </Pressable>
      </View>
      <View style={styles.actions}>
        <PillButton label={t('Tarihi değiştir')} onPress={() => setDating(true)} style={styles.flex} />
        <PillButton label={t('Sil')} onPress={remove} style={styles.flex} />
      </View>
      <DateSheet key={`${p.id}-${p.date}`} visible={dating} value={p.date} onPick={changeDate} onClose={() => setDating(false)} />
    </View>
  );
}

/** Seçilen iki fotoğrafı üst üste koyar; başlangıçta ilk ve son fotoğraf. */
function Compare({ photos, weights }: { photos: ProgressPhoto[]; weights: Measurement[] }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [ids, setIds] = useState<{ before: number | null; after: number | null }>({ before: null, after: null });
  const [slot, setSlot] = useState<'before' | 'after'>('before');
  if (photos.length < 2) {
    return <View style={styles.empty}><Text style={[type.body, styles.center]}>{t('Karşılaştırmak için en az iki fotoğraf ekle.')}</Text></View>;
  }
  const chosen = {
    before: photos.find((p) => p.id === ids.before) ?? photos[0],
    after: photos.find((p) => p.id === ids.after) ?? photos[photos.length - 1],
  };
  const w = { before: weightNear(weights, chosen.before.date), after: weightNear(weights, chosen.after.date) };
  const change = w.before != null && w.after != null ? w.after - w.before : null;
  const boxWidth = width - spacing.lg * 2;

  return (
    <ScrollView contentContainerStyle={[styles.compare, { paddingBottom: insets.bottom + spacing.xl }]}>
      <BeforeAfter before={chosen.before} after={chosen.after} width={boxWidth} height={boxWidth * PHOTO_RATIO} />
      <Text style={[type.subtitle, styles.center]}>
        {[t('{n} gün', { n: Math.abs(diffDays(chosen.after.date, chosen.before.date)) }), change != null ? `${change > 0 ? '+' : ''}${fmtDec(change)} kg` : null].filter(Boolean).join(' · ')}
      </Text>
      <View style={styles.slots}>
        {(['before', 'after'] as const).map((s) => (
          <PressableScale key={s} onPress={() => setSlot(s)} style={[styles.slot, { borderColor: slot === s ? colors.primaryLight : colors.divider }]}
            accessibilityRole="button" accessibilityState={{ selected: slot === s }}>
            <Text style={type.caption}>{s === 'before' ? t('Önce') : t('Sonra')}</Text>
            <Text style={type.subtitle} numberOfLines={1} adjustsFontSizeToFit>{longDate(chosen[s].date)}</Text>
            <Text style={type.caption}>{w[s] != null ? `${fmtDec(w[s]!)} kg` : '—'}</Text>
          </PressableScale>
        ))}
      </View>
      <Text style={type.caption}>{slot === 'before' ? t('Önceki fotoğrafı seç') : t('Sonraki fotoğrafı seç')}</Text>
      <FlatList
        data={photos} horizontal showsHorizontalScrollIndicator={false} keyExtractor={(p) => String(p.id)}
        contentContainerStyle={styles.strip} extraData={chosen[slot].id}
        renderItem={({ item }) => (
          <Pressable onPress={() => setIds({ ...ids, [slot]: item.id })} accessibilityRole="imagebutton"
            accessibilityState={{ selected: chosen[slot].id === item.id }} accessibilityLabel={longDate(item.date)}>
            <PhotoImage photo={item} style={[styles.stripPhoto, { borderColor: chosen[slot].id === item.id ? colors.primaryLight : 'transparent' }]} />
          </Pressable>
        )}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  modes: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  cta: { alignSelf: 'stretch', marginTop: spacing.md },
  gallery: { paddingHorizontal: spacing.lg, gap: spacing.xs },
  month: { marginTop: spacing.md, marginBottom: spacing.xs },
  photoRow: { flexDirection: 'row', gap: spacing.xs },
  thumb: { borderRadius: radius.sm },
  dayTag: {
    position: 'absolute', left: 6, bottom: 6, minWidth: 26, textAlign: 'center', paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill,
    overflow: 'hidden', backgroundColor: colors.primary, color: colors.onPrimary, fontSize: 12, fontWeight: '700',
  },
  dayRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  dayInfo: { flex: 1, alignItems: 'center', gap: 2 },
  actions: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg },
  compare: { paddingHorizontal: spacing.lg, gap: spacing.md },
  slots: { flexDirection: 'row', gap: spacing.sm },
  slot: { flex: 1, padding: spacing.md, gap: 2, borderRadius: radius.md, borderWidth: 2, backgroundColor: colors.surface },
  strip: { gap: spacing.sm },
  stripPhoto: { width: 66, height: 88, borderRadius: radius.sm, borderWidth: 3 },
});
