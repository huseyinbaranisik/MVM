import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Icon } from '@/components/Icon';
import { PrefsSync } from '@/components/PrefsSync';
import { Splash, SplashStill } from '@/components/Splash';
import { SignIn } from '@/components/SignIn';
import { StreakSync } from '@/components/StreakSync';
import { WidgetSync } from '@/components/WidgetSync';
import { OverlayHost } from '@/components/ui/overlays';
import { PillButton } from '@/components/ui/PillButton';
import { notify } from '@/db/bus';
import { ensureUserData } from '@/db/repos/bootstrap';
import { supabase } from '@/db/supabase';
import '@/services/notifications'; // bildirim gösterim davranışını kaydeder
import { colors, spacing, type } from '@/theme';
import { t } from '@/i18n';
import { OfflineSync } from '@/components/OfflineSync';
import { clearOfflineData } from '@/db/offline';
import { Image } from 'expo-image';
import { WaterReminderSync } from '@/components/WaterReminderSync';
import { cancelWaterReminders } from '@/services/waterReminderSync';

const navTheme = {
  ...(colors.dark ? DarkTheme : DefaultTheme),
  colors: { ...(colors.dark ? DarkTheme : DefaultTheme).colors, background: colors.background, card: colors.background, primary: colors.primaryLight, text: colors.textPrimary, border: colors.divider },
};

/** Uygulamanın kendi hata ekranı (Expo Router, render hatalarında bunu gösterir). */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={styles.error}>
      <Icon name="error" size={48} color={colors.primaryLight} />
      <Text style={[type.title, styles.center]}>{t('Bir şeyler ters gitti')}</Text>
      <Text style={[type.caption, styles.center]} numberOfLines={4}>
        {t('Verilerin güvende. Tekrar denemek genelde sorunu çözer.')} ({error.message})
      </Text>
      <PillButton label={t('Tekrar dene')} variant="primary" onPress={retry} />
    </View>
  );
}

/** Oturum yoksa giriş ekranı; varsa hesabı ilk kez kurar, sonra uygulamayı gösterir. */
function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [ready, setReady] = useState<string | null>(null); // kurulumu tamamlanan kullanıcı id'si
  const [failed, setFailed] = useState(false);
  const userId = session?.user.id ?? null;
  // kurulum bir kez yapılır: sonraki açılışlarda sunucuya sormadan hemen başla
  const setupKey = `mvm.setupDone.${userId}`;
  const setupDone = !!userId && globalThis.localStorage?.getItem(setupKey) === '1';

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    // ilk oturum ve token yenileme olaylarında her şeyi yeniden yükletme: açılışta tüm sorgular iki kez çalışıyordu
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      // anahtar yenilenemediğinde (ağ yok) oturumsuz olay gelir; gerçek çıkış yalnızca SIGNED_OUT'tur
      if (s || e === 'SIGNED_OUT') setSession(s);
      if (e === 'SIGNED_OUT') { // başka hesabın saklanmış verisi ve fotoğrafları cihazda kalmasın
        clearOfflineData();
        void cancelWaterReminders();
        Image.clearDiskCache().catch(() => {});
        Image.clearMemoryCache().catch(() => {});
      }
      if (e === 'SIGNED_IN' || e === 'SIGNED_OUT' || e === 'USER_UPDATED') notify('*');
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId || setupDone) return;
    let alive = true;
    ensureUserData().then(() => { globalThis.localStorage?.setItem(setupKey, '1'); })
      .then(() => { if (alive) { setFailed(false); setReady(userId); } }, (e) => {
        console.warn('Hesap kurulamadı', e);
        if (alive) setFailed(true);
      });
    return () => { alive = false; };
  }, [userId, failed, setupDone, setupKey]);

  if (session === undefined) return <SplashStill />;
  if (!session) return <SignIn />;
  if (failed) {
    return (
      <View style={styles.error}>
        <Icon name="cloud_off" size={48} color={colors.primaryLight} />
        <Text style={[type.title, styles.center]}>{t('Sunucuya ulaşılamadı')}</Text>
        <Text style={[type.caption, styles.center]}>{t('İnternet bağlantını kontrol edip tekrar dene.')}</Text>
        <PillButton label={t('Tekrar dene')} variant="primary" onPress={() => setFailed(false)} />
      </View>
    );
  }
  if (!setupDone && ready !== userId) return <SplashStill />;
  return <>{children}</>;
}

export default function RootLayout() {
  const [splash, setSplash] = useState(true);
  const endSplash = useCallback(() => setSplash(false), []);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <ThemeProvider value={navTheme}>
        <AuthGate>
            <PrefsSync />
            <OfflineSync />
            <StreakSync />
            <WidgetSync />
            <WaterReminderSync />
            <Stack screenOptions={{ headerShown: false, animation: 'ios_from_right', contentStyle: { backgroundColor: colors.background } }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
              <Stack.Screen name="workout/summary/[sessionId]" options={{ animation: 'fade_from_bottom' }} />
            </Stack>
        </AuthGate>
        <OverlayHost />
      </ThemeProvider>
      {/* açılış animasyonu her açılışta tam süre oynar; uygulama altında yüklenmeye devam eder */}
      {splash ? <Splash onDone={endSplash} /> : null}
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  error: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, padding: spacing.xxl },
  center: { textAlign: 'center' },
});
