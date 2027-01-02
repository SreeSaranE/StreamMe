import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatEpisodeCode, getSeriesHistoryEpisodes } from '@shared/catalog';
import { formatDuration } from '@shared/playback';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { decodeParam, encodeParam, useSafeBack } from '@/lib/navigation';

export default function SeriesHistoryScreen() {
  const { name } = useLocalSearchParams<{ name?: string | string[] }>();
  const series = decodeParam(name);
  const {
    movies,
    progress,
    favorites,
    offlineMode,
    error,
    toggleFavorite,
    clearProgress,
    clearProgressGroup,
  } = useLibrary();
  const { colors } = usePreferences();

  const episodes = useMemo(
    () => getSeriesHistoryEpisodes(movies, progress, series),
    [movies, progress, series],
  );

  const title = episodes[0]?.series_name?.trim() || series || 'History';

  const handleClearAll = () => {
    const count = episodes.length;
    Alert.alert(
      'Clear series history?',
      `Remove watch history for ${count} episode${count === 1 ? '' : 's'} of "${title}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear all',
          style: 'destructive',
          onPress: () => void clearProgressGroup(episodes.map((e) => e.drive_file_id)),
        },
      ],
    );
  };

  const handleBackToHistory = useSafeBack('/history');

  const headerRight =
    episodes.length > 0 ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Clear watch history for ${title}`}
        hitSlop={8}
        onPress={handleClearAll}
        style={styles.headerActionBtn}
      >
        <Text style={[styles.headerActionText, { color: colors.danger }]}>Clear all</Text>
      </Pressable>
    ) : undefined;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScreenHeader
        title={title}
        subtitle={episodes.length ? `${episodes.length} watched` : undefined}
        right={headerRight}
      />

      {!episodes.length ? (
        <View style={styles.emptyWrap}>
          <ErrorBanner message={error} />
          <EmptyState
            title="No watched episodes"
            message="Watched episodes from this series will appear here."
            actionLabel="Back to History"
            onAction={handleBackToHistory}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <ErrorBanner message={error} />

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: '/series/[name]',
                params: { name: encodeParam(title) },
              })
            }
            style={[
              styles.openSeriesBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.openSeriesLeft}>
              <Ionicons name="albums-outline" size={16} color={colors.text} />
              <Text style={[styles.openSeriesText, { color: colors.text }]}>Open series</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </Pressable>

          <View
            style={[
              styles.epList,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {episodes.map((ep, idx) => {
              const p = progress[ep.drive_file_id];
              const pct =
                p && p.duration_seconds > 0
                  ? Math.min(100, Math.round((p.position_seconds / p.duration_seconds) * 100))
                  : 0;
              const liked = favorites.has(ep.drive_file_id);
              const epCode = formatEpisodeCode(ep.season, ep.episode);
              const epTitle = ep.episode_title || ep.title;
              const dur = formatDuration(ep.duration_seconds);
              const status = p?.completed ? 'Watched' : p ? `${pct}%` : '';
              const meta = [dur, status].filter(Boolean).join(' · ');

              return (
                <View
                  key={ep.drive_file_id}
                  style={[
                    styles.epRow,
                    idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
                  ]}
                >
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/watch/[id]',
                        params: { id: ep.drive_file_id },
                      })
                    }
                    style={styles.epMain}
                  >
                    <Text style={[styles.epNum, { color: colors.muted }]}>{epCode || '—'}</Text>
                    <View style={styles.epBody}>
                      <Text style={[styles.epTitle, { color: colors.text }]} numberOfLines={2}>
                        {epTitle}
                      </Text>
                      {meta ? (
                        <Text style={[styles.epMeta, { color: colors.muted }]}>{meta}</Text>
                      ) : null}
                      {p ? (
                        <View style={[styles.epProgressTrack, { backgroundColor: colors.active }]}>
                          <View
                            style={[
                              styles.epProgressFill,
                              {
                                width: `${p.completed ? 100 : pct}%`,
                                backgroundColor: colors.text,
                              },
                            ]}
                          />
                        </View>
                      ) : null}
                    </View>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${epTitle} from watch history`}
                    hitSlop={6}
                    onPress={() => void clearProgress(ep.drive_file_id)}
                    style={styles.epIconBtn}
                  >
                    <Ionicons name="close" size={16} color={colors.muted} />
                  </Pressable>

                  {!offlineMode ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        liked ? `Remove ${epTitle} from My List` : `Add ${epTitle} to My List`
                      }
                      hitSlop={6}
                      onPress={() => void toggleFavorite(ep)}
                      style={styles.epIconBtn}
                    >
                      <Ionicons
                        name={liked ? 'heart' : 'heart-outline'}
                        size={16}
                        color={liked ? colors.text : colors.muted}
                      />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  emptyWrap: { padding: 16, gap: 12 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  headerActionBtn: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  headerActionText: {
    fontSize: 13,
    fontWeight: '500',
  },
  openSeriesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 6,
    borderWidth: 1,
  },
  openSeriesLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  openSeriesText: {
    fontSize: 14,
    fontWeight: '500',
  },
  epList: {
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
  },
  epRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 8,
  },
  epMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minWidth: 0,
  },
  epNum: {
    fontSize: 12,
    fontWeight: '600',
    width: 54,
    textAlign: 'left',
  },
  epBody: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  epTitle: {
    fontSize: 14,
    fontWeight: '500',
  },
  epMeta: {
    fontSize: 12,
  },
  epProgressTrack: {
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 4,
  },
  epProgressFill: {
    height: '100%',
  },
  epIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
