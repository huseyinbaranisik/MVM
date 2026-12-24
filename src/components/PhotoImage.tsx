import { Image, type ImageStyle } from 'expo-image';
import { StyleSheet, View, type StyleProp } from 'react-native';

import { Icon } from '@/components/Icon';
import type { ProgressPhoto } from '@/db/repos/progressPhotos';
import { colors } from '@/theme';

/** İlerleme fotoğrafı. İmzalı adres her seferinde değiştiği için önbellek anahtarı dosya yoludur; adres yoksa simge. */
export function PhotoImage({ photo, style, fit = 'cover' }: { photo: ProgressPhoto; style: StyleProp<ImageStyle>; fit?: 'cover' | 'contain' }) {
  if (!photo.url) {
    return <View style={[style as object, styles.empty]}><Icon name="cloud_off" color={colors.textSecondary} /></View>;
  }
  return (
    <Image source={{ uri: photo.url, cacheKey: photo.path }} recyclingKey={photo.path} style={style} contentFit={fit} transition={150}
      accessibilityIgnoresInvertColors />
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceElevated },
});
