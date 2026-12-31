import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  PLAYBACK_SPEEDS,
  SKIP_SECONDS,
  SUBTITLE_SIZES,
  SYNC_INTERVALS,
  THEME_MODES,
  type SubtitleSize,
  type SyncIntervalMinutes,
  type ThemeMode,
} from '@shared/preferences';
import type { Movie } from '@shared/types';
import { ErrorBanner } from '@/components/ErrorBanner';
import { useAuth } from '@/context/AuthContext';
import { useDownloads } from '@/context/DownloadsContext';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { formatBytes } from '@/lib/downloads';

const THEME_LABELS: Record<ThemeMode, string> = {
  light: 'Light',
  dark: 'Dark',
  system: 'System',
};

const SUBTITLE_LABELS: Record<SubtitleSize, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
};

const SYNC_LABELS: Record<SyncIntervalMinutes, string> = {
  10: '10m',
  30: '30m',
  0: 'Off',
};

function formatLastSynced(movies: Movie[]): string {
  const newest = Math.max(0, ...movies.map((m) => Date.parse(m.synced_at) || 0));
  if (!newest) return 'never';
  const diffMin = Math.floor((Date.now() - newest) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(newest).toLocaleDateString();
}

export default function SettingsScreen() {
  const { session, signOut } = useAuth();
  const { movies, syncing, error, sync } = useLibrary();
  const { completedDownloads, totalBytesUsed } = useDownloads();
  const { prefs, colors, updatePrefs } = usePreferences();

  const countLabel = `${movies.length} video${movies.length === 1 ? '' : 's'}`;
  const resumeOn = prefs.resumeMode === 'auto';

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.text }]}>Settings</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <ErrorBanner message={error} />

        <Text style={[styles.sectionLabel, { color: colors.muted }]}>Appearance</Text>
        <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.stackRow}>
            <Text style={[styles.label, { color: colors.text }]}>Theme</Text>
            <View style={styles.segment}>
              {THEME_MODES.map((mode) => {
                const active = prefs.themeMode === mode;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => updatePrefs({ themeMode: mode })}
                    style={[
                      styles.segBtn,
                      {
                        backgroundColor: active ? colors.invBg : 'transparent',
                        borderColor: active ? colors.invBg : colors.borderStrong,
                      },
                    ]}
                  >
                    <Text style={[styles.segText, { color: active ? colors.invFg : colors.text }]}>
                      {THEME_LABELS[mode]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        <Text style={[styles.sectionLabel, { color: colors.muted }]}>Playback</Text>
        <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.switchRow}>
            <Text style={[styles.label, { color: colors.text }]}>Resume where I left off</Text>
            <Switch
              value={resumeOn}
              onValueChange={(val) => updatePrefs({ resumeMode: val ? 'auto' : 'start' })}
              trackColor={{ false: colors.borderStrong, true: colors.invBg }}
              thumbColor={colors.surface}
            />
          </View>
          <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.text }]}>Auto-play next</Text>
            <Switch
              value={prefs.autoPlayNext}
              onValueChange={(val) => updatePrefs({ autoPlayNext: val })}
              trackColor={{ false: colors.borderStrong, true: colors.invBg }}
              thumbColor={colors.surface}
            />
          </View>
          <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.text }]}>Auto-enable subtitles</Text>
            <Switch
              value={prefs.autoSubtitles}
              onValueChange={(val) => updatePrefs({ autoSubtitles: val })}
              trackColor={{ false: colors.borderStrong, true: colors.invBg }}
              thumbColor={colors.surface}
            />
          </View>
          <View style={[styles.stackRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.text }]}>Subtitle size</Text>
            <View style={styles.segment}>
              {SUBTITLE_SIZES.map((size) => {
                const active = prefs.subtitleSize === size;
                return (
                  <Pressable
                    key={size}
                    onPress={() => updatePrefs({ subtitleSize: size })}
                    style={[
                      styles.segBtn,
                      {
                        backgroundColor: active ? colors.invBg : 'transparent',
                        borderColor: active ? colors.invBg : colors.borderStrong,
                      },
                    ]}
                  >
                    <Text style={[styles.segText, { color: active ? colors.invFg : colors.text }]}>
                      {SUBTITLE_LABELS[size]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={[styles.stackRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.text }]}>Skip interval</Text>
            <View style={styles.segment}>
              {SKIP_SECONDS.map((sec) => {
                const active = prefs.skipSeconds === sec;
                return (
                  <Pressable
                    key={sec}
                    onPress={() => updatePrefs({ skipSeconds: sec })}
                    style={[
                      styles.segBtn,
                      {
                        backgroundColor: active ? colors.invBg : 'transparent',
                        borderColor: active ? colors.invBg : colors.borderStrong,
                      },
                    ]}
                  >
                    <Text style={[styles.segText, { color: active ? colors.invFg : colors.text }]}>
                      {sec}s
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={[styles.stackRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.text }]}>Default speed</Text>
            <View style={styles.segment}>
              {PLAYBACK_SPEEDS.map((spd) => {
                const active = prefs.defaultSpeed === spd;
                return (
                  <Pressable
                    key={spd}
                    onPress={() => updatePrefs({ defaultSpeed: spd })}
                    style={[
                      styles.segBtn,
                      {
                        backgroundColor: active ? colors.invBg : 'transparent',
                        borderColor: active ? colors.invBg : colors.borderStrong,
                      },
                    ]}
                  >
                    <Text style={[styles.segText, { color: active ? colors.invFg : colors.text }]}>
                      {spd}x
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        <Text style={[styles.sectionLabel, { color: colors.muted }]}>Library</Text>
        <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.stackRow}>
            <View>
              <Text style={[styles.label, { color: colors.text }]}>Google Drive sync</Text>
              <Text style={[styles.hint, { color: colors.muted }]}>
                {countLabel} · Last synced {formatLastSynced(movies)}
              </Text>
            </View>
            <View style={styles.actions}>
              <Pressable
                disabled={syncing}
                onPress={() => void sync(false)}
                style={[
                  styles.btn,
                  {
                    backgroundColor: colors.invBg,
                    borderColor: colors.invBg,
                    opacity: syncing ? 0.6 : 1,
                  },
                ]}
              >
                {syncing ? (
                  <ActivityIndicator size="small" color={colors.invFg} />
                ) : (
                  <Text style={[styles.btnText, { color: colors.invFg }]}>Sync now</Text>
                )}
              </Pressable>
              <Pressable
                disabled={syncing}
                onPress={() => void sync(true)}
                style={[styles.btn, { borderColor: colors.borderStrong, opacity: syncing ? 0.6 : 1 }]}
              >
                <Text style={[styles.btnText, { color: colors.text }]}>Refresh metadata</Text>
              </Pressable>
            </View>
          </View>

          <View style={[styles.stackRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.text }]}>Auto-sync on open</Text>
            <View style={styles.segment}>
              {SYNC_INTERVALS.map((interval) => {
                const active = prefs.syncIntervalMinutes === interval;
                return (
                  <Pressable
                    key={interval}
                    onPress={() => updatePrefs({ syncIntervalMinutes: interval })}
                    style={[
                      styles.segBtn,
                      {
                        backgroundColor: active ? colors.invBg : 'transparent',
                        borderColor: active ? colors.invBg : colors.borderStrong,
                      },
                    ]}
                  >
                    <Text style={[styles.segText, { color: active ? colors.invFg : colors.text }]}>
                      {SYNC_LABELS[interval]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Pressable
            onPress={() => router.push('/downloads')}
            style={[styles.linkRow, { borderTopWidth: 1, borderTopColor: colors.border }]}
          >
            <View style={styles.linkBody}>
              <Text style={[styles.label, { color: colors.text }]}>Downloads</Text>
              {completedDownloads.length > 0 ? (
                <Text style={[styles.hint, { color: colors.muted }]}>
                  {completedDownloads.length} video{completedDownloads.length === 1 ? '' : 's'} ·{' '}
                  {formatBytes(totalBytesUsed)}
                </Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </Pressable>

          <Pressable
            onPress={() => router.push('/history')}
            style={[styles.linkRow, { borderTopWidth: 1, borderTopColor: colors.border }]}
          >
            <Text style={[styles.label, { color: colors.text }]}>Watch History</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </Pressable>
        </View>

        <Text style={[styles.sectionLabel, { color: colors.muted }]}>Account</Text>
        <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.accountRow}>
            <Text style={[styles.label, { color: colors.text, flex: 1 }]} numberOfLines={1}>
              {session?.user?.email ?? ''}
            </Text>
            <Pressable
              onPress={() => void signOut()}
              style={[styles.signOutBtn, { borderColor: colors.borderStrong }]}
            >
              <Text style={[styles.btnText, { color: colors.text }]}>Sign out</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    height: 52,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderBottomWidth: 1,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  content: {
    padding: 16,
    gap: 10,
    paddingBottom: 32,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 8,
  },
  box: {
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  stackRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  linkBody: {
    flex: 1,
    minWidth: 0,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
  },
  hint: {
    fontSize: 12,
    marginTop: 2,
  },
  segment: {
    flexDirection: 'row',
    gap: 6,
  },
  segBtn: {
    flex: 1,
    height: 34,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 12,
    fontWeight: '500',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  btn: {
    flex: 1,
    height: 38,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  signOutBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    fontSize: 13,
    fontWeight: '500',
  },
});
