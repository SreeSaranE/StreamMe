import { StatusBar } from 'expo-status-bar';
import { router, Stack, useNavigationContainerRef } from 'expo-router';
import { useEffect, useMemo, useRef, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { DownloadsProvider, useDownloads } from '@/context/DownloadsContext';
import { LibraryProvider, useLibrary } from '@/context/LibraryContext';
import { PreferencesProvider, usePreferences } from '@/context/PreferencesContext';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { clearBackInFlight, isBackInFlight, markBackInFlight } from '@/lib/navigation';
import SignInScreen from './sign-in';

type RawStackScreenOptions = ComponentProps<typeof Stack>['screenOptions'];
type StackScreenOptions = Exclude<
  RawStackScreenOptions,
  ((...args: never[]) => unknown) | undefined
>;

function BackNavigationGuard() {
  const navigationRef = useNavigationContainerRef();

  useEffect(() => {
    const unsubscribe = navigationRef.addListener('state', clearBackInFlight);
    return unsubscribe;
  }, [navigationRef]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isBackInFlight()) {
        return true;
      }
      if (router.canGoBack()) {
        markBackInFlight();
      }
      return false;
    });

    return () => {
      sub.remove();
      clearBackInFlight();
    };
  }, []);

  return null;
}

function AppGate() {
  const { session, signOut } = useAuth();
  const {
    ready,
    offline,
    offlineMode,
    offlinePromptVisible,
    offlineNotice,
    denied,
    error,
    retry,
    enterOfflineMode,
    dismissOfflinePrompt,
  } = useLibrary();
  const { completedDownloads } = useDownloads();
  const { colors, resolvedTheme } = usePreferences();
  const reduceMotion = useReduceMotion();
  const promptShownRef = useRef(false);

  const screenOptions = useMemo<StackScreenOptions>(
    () => ({
      headerShown: false,
      animation: reduceMotion ? 'none' : 'slide_from_right',
      contentStyle: { backgroundColor: colors.bg },
    }),
    [colors.bg, reduceMotion],
  );

  const fadeScreenOptions = useMemo<StackScreenOptions>(
    () => ({
      animation: reduceMotion ? 'none' : 'fade',
      ...(reduceMotion ? null : { animationDuration: 240 }),
    }),
    [reduceMotion],
  );

  const watchScreenOptions = useMemo<StackScreenOptions>(
    () => ({
      animation: reduceMotion ? 'none' : 'fade_from_bottom',
      ...(reduceMotion ? null : { animationDuration: 240 }),
    }),
    [reduceMotion],
  );

  useEffect(() => {
    if (!offlinePromptVisible) {
      promptShownRef.current = false;
      return;
    }
    if (!ready || offlineMode || promptShownRef.current) return;

    promptShownRef.current = true;
    const dlCount = completedDownloads.length;
    const message =
      dlCount > 0
        ? `No internet connection. Switch to Offline Mode to browse and play your ${dlCount} downloaded video${dlCount === 1 ? '' : 's'}?`
        : 'No internet connection. Switch to Offline Mode to view downloaded content?';

    Alert.alert(
      "You're offline",
      message,
      [
        {
          text: 'Not now',
          style: 'cancel',
          onPress: () => {
            promptShownRef.current = false;
            dismissOfflinePrompt();
          },
        },
        {
          text: 'Offline Mode',
          onPress: () => {
            promptShownRef.current = false;
            enterOfflineMode();
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          promptShownRef.current = false;
          dismissOfflinePrompt();
        },
      },
    );
  }, [
    ready,
    offlineMode,
    offlinePromptVisible,
    completedDownloads.length,
    enterOfflineMode,
    dismissOfflinePrompt,
  ]);

  if (session === undefined) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.bg }]}>
        <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        <ActivityIndicator size="small" color={colors.text} />
        <Text style={[styles.muted, { color: colors.muted }]}>Loading…</Text>
      </SafeAreaView>
    );
  }

  if (!session) {
    return (
      <>
        <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        <SignInScreen />
      </>
    );
  }

  if (denied) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.bg }]}>
        <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.mark, { backgroundColor: colors.invBg }]}>
            <Text style={[styles.markText, { color: colors.invFg }]}>S</Text>
          </View>
          <Text style={[styles.title, { color: colors.text }]}>Not authorized</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            This Google account does not have access.
          </Text>
          <Pressable
            onPress={() => void signOut()}
            style={[styles.btn, { borderColor: colors.borderStrong }]}
          >
            <Text style={[styles.btnText, { color: colors.text }]}>Switch account</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!ready && !offlineMode) {
    const dlCount = completedDownloads.length;
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.bg }]}>
        <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.mark, { backgroundColor: colors.invBg }]}>
            <Text style={[styles.markText, { color: colors.invFg }]}>S</Text>
          </View>
          {offline ? (
            <>
              <Text style={[styles.title, { color: colors.text }]}>You&apos;re offline</Text>
              <Text style={[styles.body, { color: colors.muted }]}>
                {dlCount > 0
                  ? `Switch to Offline Mode to browse and watch your ${dlCount} downloaded video${dlCount === 1 ? '' : 's'}.`
                  : 'No internet connection. You can still switch to Offline Mode or retry when connected.'}
              </Text>
              {offlineNotice ? (
                <Text style={[styles.notice, { color: colors.muted }]}>{offlineNotice}</Text>
              ) : null}
              <Pressable
                onPress={enterOfflineMode}
                style={[
                  styles.btn,
                  styles.offlineBtn,
                  { backgroundColor: colors.invBg, borderColor: colors.invBg },
                ]}
              >
                <Text style={[styles.btnText, { color: colors.invFg }]}>
                  Switch to Offline Mode
                </Text>
              </Pressable>
              <View style={styles.actions}>
                <Pressable
                  onPress={retry}
                  style={[styles.btn, { borderColor: colors.borderStrong }]}
                >
                  <Text style={[styles.btnText, { color: colors.text }]}>Retry</Text>
                </Pressable>
                <Pressable
                  onPress={() => void signOut()}
                  style={[styles.btn, { borderColor: colors.borderStrong }]}
                >
                  <Text style={[styles.btnText, { color: colors.text }]}>Sign out</Text>
                </Pressable>
              </View>
            </>
          ) : error ? (
            <>
              <Text style={[styles.body, { color: colors.danger }]}>{error}</Text>
              <View style={styles.actions}>
                <Pressable
                  onPress={retry}
                  style={[styles.btn, { backgroundColor: colors.invBg, borderColor: colors.invBg }]}
                >
                  <Text style={[styles.btnText, { color: colors.invFg }]}>Retry</Text>
                </Pressable>
                <Pressable
                  onPress={() => void signOut()}
                  style={[styles.btn, { borderColor: colors.borderStrong }]}
                >
                  <Text style={[styles.btnText, { color: colors.text }]}>Sign out</Text>
                </Pressable>
              </View>
              {dlCount > 0 ? (
                <Pressable
                  onPress={enterOfflineMode}
                  style={[styles.btn, styles.offlineBtn, { borderColor: colors.borderStrong }]}
                >
                  <Text style={[styles.btnText, { color: colors.text }]}>
                    Switch to Offline Mode ({dlCount})
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : (
            <>
              <ActivityIndicator size="small" color={colors.text} />
              <Text style={[styles.muted, { color: colors.muted }]}>Loading library…</Text>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <BackNavigationGuard />
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="(tabs)" options={fadeScreenOptions} />
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="auth/callback" />
        <Stack.Screen name="folder/[name]" />
        <Stack.Screen name="collection/[name]" />
        <Stack.Screen name="series/[name]" />
        <Stack.Screen name="history/index" />
        <Stack.Screen name="history/[name]" />
        <Stack.Screen name="downloads" />
        <Stack.Screen name="watch/[id]" options={watchScreenOptions} />
      </Stack>
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <PreferencesProvider>
        <AuthProvider>
          <DownloadsProvider>
            <LibraryProvider>
              <AppGate />
            </LibraryProvider>
          </DownloadsProvider>
        </AuthProvider>
      </PreferencesProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    padding: 24,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    gap: 12,
  },
  mark: {
    width: 36,
    height: 36,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: {
    fontSize: 18,
    fontWeight: '700',
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  body: {
    fontSize: 14,
    textAlign: 'center',
  },
  muted: {
    fontSize: 14,
  },
  notice: {
    fontSize: 12,
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  btn: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineBtn: {
    width: '100%',
    marginTop: 2,
  },
  btnText: {
    fontSize: 14,
    fontWeight: '500',
  },
});
