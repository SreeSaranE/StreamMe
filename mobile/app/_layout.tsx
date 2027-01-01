import { StatusBar } from 'expo-status-bar';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { DownloadsProvider, useDownloads } from '@/context/DownloadsContext';
import { LibraryProvider, useLibrary } from '@/context/LibraryContext';
import { PreferencesProvider, usePreferences } from '@/context/PreferencesContext';
import SignInScreen from './sign-in';

function AppGate() {
  const { session, signOut } = useAuth();
  const { ready, denied, error, isConnected, retry } = useLibrary();
  const { completedDownloads, loaded: downloadsLoaded } = useDownloads();
  const { colors, resolvedTheme } = usePreferences();
  const [offlineBrowsing, setOfflineBrowsing] = useState(false);

  useEffect(() => {
    if (!session || ready) {
      setOfflineBrowsing(false);
    }
  }, [session, ready]);

  useEffect(() => {
    if (
      session &&
      !ready &&
      !denied &&
      error &&
      downloadsLoaded &&
      !isConnected &&
      completedDownloads.length > 0
    ) {
      setOfflineBrowsing(true);
    }
  }, [session, ready, denied, error, downloadsLoaded, isConnected, completedDownloads.length]);

  useEffect(() => {
    if (offlineBrowsing && !ready) {
      router.replace('/downloads');
    }
  }, [offlineBrowsing, ready]);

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

  if (!ready && !offlineBrowsing) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.bg }]}>
        <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.mark, { backgroundColor: colors.invBg }]}>
            <Text style={[styles.markText, { color: colors.invFg }]}>S</Text>
          </View>
          {error ? (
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
              {completedDownloads.length > 0 ? (
                <Pressable
                  onPress={() => setOfflineBrowsing(true)}
                  style={[styles.btn, styles.offlineBtn, { borderColor: colors.borderStrong }]}
                >
                  <Text style={[styles.btnText, { color: colors.text }]}>
                    Open Downloads ({completedDownloads.length})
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
    <>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="auth/callback" />
        <Stack.Screen name="folder/[name]" />
        <Stack.Screen name="collection/[name]" />
        <Stack.Screen name="series/[name]" />
        <Stack.Screen name="history/index" />
        <Stack.Screen name="history/[name]" />
        <Stack.Screen name="downloads" />
        <Stack.Screen name="watch/[id]" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <PreferencesProvider>
        <AuthProvider>
          <LibraryProvider>
            <DownloadsProvider>
              <AppGate />
            </DownloadsProvider>
          </LibraryProvider>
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
