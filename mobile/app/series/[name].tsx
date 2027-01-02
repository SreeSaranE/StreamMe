import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  EXTRA_SEASON,
  formatEpisodeCode,
  formatSeasonLabel,
  getNextSeriesEpisode,
  isEpisode,
  isExtraEpisode,
  isGroupFavorited,
  sortEpisodes,
  sortSeasons,
} from '@shared/catalog';
import { formatDuration } from '@shared/playback';
import type { Movie } from '@shared/types';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { PosterImage } from '@/components/PosterImage';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AnimatedPaneTransition } from '@/components/ui/AnimatedPaneTransition';
import { useDownloads } from '@/context/DownloadsContext';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { formatBytes } from '@/lib/downloads';
import { decodeParam } from '@/lib/navigation';

export default function SeriesScreen() {
  const { name } = useLocalSearchParams<{ name?: string | string[] }>();
  const series = decodeParam(name);
  const {
    movies,
    progress,
    favorites,
    offlineMode,
    error,
    toggleFavorite,
    toggleFavoriteGroup,
    clearProgress,
  } = useLibrary();
  const {
    getDownload,
    openDownloadModal,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    removeDownload,
  } = useDownloads();
  const { colors } = usePreferences();

  const handleEpisodeDownload = (ep: Movie) => {
    const rec = getDownload(ep.drive_file_id);
    if (!rec) {
      if (offlineMode) return;
      openDownloadModal(ep);
      return;
    }
    const pct =
      rec.totalBytes > 0 ? Math.min(100, Math.round((rec.bytesWritten / rec.totalBytes) * 100)) : 0;
    if (rec.status === 'queued') {
      Alert.alert('Download queued', ep.title, [
        { text: 'Keep waiting', style: 'cancel' },
        {
          text: 'Cancel',
          style: 'destructive',
          onPress: () => void cancelDownload(ep.drive_file_id),
        },
      ]);
    } else if (rec.status === 'downloading') {
      Alert.alert('Downloading', `${ep.title} (${pct}%)`, [
        { text: 'Continue', style: 'cancel' },
        { text: 'Pause', onPress: () => void pauseDownload(ep.drive_file_id) },
        {
          text: 'Cancel',
          style: 'destructive',
          onPress: () => void cancelDownload(ep.drive_file_id),
        },
      ]);
    } else if (rec.status === 'paused') {
      Alert.alert('Download paused', `${ep.title} (${pct}%)`, [
        { text: 'Close', style: 'cancel' },
        { text: 'Resume', onPress: () => resumeDownload(ep.drive_file_id) },
        {
          text: 'Cancel',
          style: 'destructive',
          onPress: () => void cancelDownload(ep.drive_file_id),
        },
      ]);
    } else if (rec.status === 'error') {
      Alert.alert(
        'Download failed',
        rec.error || 'Could not download this episode.',
        [
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => void cancelDownload(ep.drive_file_id),
          },
          { text: 'Reconfigure', onPress: () => openDownloadModal(ep) },
          { text: 'Retry', onPress: () => resumeDownload(ep.drive_file_id) },
        ],
        { cancelable: true },
      );
    } else {
      Alert.alert('Downloaded', `${ep.title} (${formatBytes(rec.totalBytes)})`, [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => void removeDownload(ep.drive_file_id),
        },
      ]);
    }
  };

  const key = series.trim().toLowerCase();
  const episodes = useMemo(
    () =>
      sortEpisodes(
        movies.filter((m) => isEpisode(m) && m.series_name?.trim().toLowerCase() === key),
      ),
    [movies, key],
  );
  const seasons = useMemo(
    () => sortSeasons([...new Set(episodes.map((e) => e.season ?? 1))]),
    [episodes],
  );
  const nextEpisode = useMemo(
    () => getNextSeriesEpisode(episodes, progress),
    [episodes, progress],
  );

  const [activeSeason, setActiveSeason] = useState<number>(
    () => nextEpisode?.season ?? seasons[0] ?? 1,
  );

  useEffect(() => {
    if (seasons.length && !seasons.includes(activeSeason)) {
      setActiveSeason(nextEpisode?.season ?? seasons[0]);
    }
  }, [seasons, activeSeason, nextEpisode]);

  useEffect(() => {
    setActiveSeason(nextEpisode?.season ?? seasons[0] ?? 1);
    // Reset selected season only when switching to a different series.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!episodes.length) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
        <ScreenHeader title={series || 'Series'} />
        <View style={styles.emptyWrap}>
          <ErrorBanner message={error} />
          <EmptyState
            title="Series not found"
            message="No episodes are currently available for this show."
            actionLabel="Back to Home"
            onAction={() => router.replace('/(tabs)')}
          />
        </View>
      </SafeAreaView>
    );
  }

  const title = episodes[0].series_name?.trim() || series;
  const posterMovie =
    episodes.find((e) => Boolean((e.poster_file_id && e.poster_mime_type) || e.poster_url || e.series_poster_url)) ??
    episodes[0];
  const overview = episodes.find((e) => e.series_overview?.trim())?.series_overview ?? null;
  const regularSeasons = seasons.filter((s) => s !== EXTRA_SEASON);
  const extraCount = episodes.filter(isExtraEpisode).length;
  const regularEpCount = episodes.length - extraCount;

  const metaParts: string[] = [];
  if (regularSeasons.length > 0) {
    metaParts.push(`${regularSeasons.length} season${regularSeasons.length === 1 ? '' : 's'}`);
    metaParts.push(`${regularEpCount} episode${regularEpCount === 1 ? '' : 's'}`);
  }
  if (extraCount > 0) {
    metaParts.push(`${extraCount} extra${extraCount === 1 ? '' : 's'}`);
  }

  const seasonEpisodes = episodes.filter((e) => (e.season ?? 1) === activeSeason);
  const nextProgress = nextEpisode ? progress[nextEpisode.drive_file_id] : undefined;
  const seriesLiked = isGroupFavorited(episodes, favorites);
  const nextLabel = nextEpisode
    ? isExtraEpisode(nextEpisode) && nextEpisode.episode == null
      ? nextEpisode.title
      : formatEpisodeCode(nextEpisode.season, nextEpisode.episode) || nextEpisode.title
    : '';
  const ctaLabel = nextEpisode
    ? `${nextProgress && !nextProgress.completed ? 'Continue' : 'Play'} ${nextLabel}`
    : 'Play';

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScreenHeader title={title} subtitle={metaParts.join(' · ')} />

      <ScrollView contentContainerStyle={styles.content}>
        <ErrorBanner message={error} />

        <View style={styles.hero}>
          <View style={styles.posterWrap}>
            <PosterImage movie={posterMovie} fallbackTitle={title} />
          </View>
          <View style={styles.heroInfo}>
            <Text style={[styles.heroTitle, { color: colors.text }]}>{title}</Text>
            <Text style={[styles.heroMeta, { color: colors.muted }]}>{metaParts.join(' · ')}</Text>
            {overview ? (
              <Text style={[styles.overview, { color: colors.muted }]}>{overview}</Text>
            ) : null}
            <View style={styles.heroActions}>
              {nextEpisode ? (
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/watch/[id]',
                      params: { id: nextEpisode.drive_file_id },
                    })
                  }
                  style={[
                    styles.ctaBtn,
                    { backgroundColor: colors.invBg, borderColor: colors.invBg },
                  ]}
                >
                  <Text style={[styles.ctaText, { color: colors.invFg }]} numberOfLines={1}>
                    {ctaLabel}
                  </Text>
                </Pressable>
              ) : null}
              {!offlineMode ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: seriesLiked }}
                  onPress={() => void toggleFavoriteGroup(episodes)}
                  style={[
                    styles.ctaBtn,
                    seriesLiked
                      ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
                      : { backgroundColor: 'transparent', borderColor: colors.borderStrong },
                  ]}
                >
                  <Text
                    style={[styles.ctaText, { color: seriesLiked ? colors.invFg : colors.text }]}
                  >
                    {seriesLiked ? 'In My List' : 'My List'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>

        {seasons.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.seasonTabs}
          >
            {seasons.map((s) => {
              const active = activeSeason === s;
              return (
                <Pressable
                  key={s}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setActiveSeason(s)}
                  style={[
                    styles.seasonTab,
                    active
                      ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
                      : { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text
                    style={[styles.seasonTabText, { color: active ? colors.invFg : colors.text }]}
                  >
                    {formatSeasonLabel(s)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <AnimatedPaneTransition
          transitionKey={activeSeason}
          orderIndex={Math.max(0, seasons.indexOf(activeSeason))}
        >
        <View
          style={[
            styles.epList,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {seasonEpisodes.map((ep, idx) => {
            const p = progress[ep.drive_file_id];
            const pct =
              p && p.duration_seconds > 0
                ? Math.min(100, Math.round((p.position_seconds / p.duration_seconds) * 100))
                : 0;
            const liked = favorites.has(ep.drive_file_id);
            const dl = getDownload(ep.drive_file_id);
            const dlPct =
              dl && dl.totalBytes > 0
                ? Math.min(100, Math.round((dl.bytesWritten / dl.totalBytes) * 100))
                : 0;
            const isDownloading = dl?.status === 'downloading';
            const isPaused = dl?.status === 'paused';
            const isQueued = dl?.status === 'queued';
            const dlStatusText = isDownloading
              ? dl.totalBytes > 0
                ? `Downloading ${dlPct}% · ${formatBytes(dl.bytesWritten)} / ${formatBytes(dl.totalBytes)}`
                : `Downloading ${dlPct}%`
              : isPaused
                ? dl.totalBytes > 0
                  ? `Paused ${dlPct}% · ${formatBytes(dl.bytesWritten)} / ${formatBytes(dl.totalBytes)}`
                  : `Paused ${dlPct}%`
                : isQueued
                  ? dl.totalBytes > 0
                    ? `Download queued · ${formatBytes(dl.totalBytes)}`
                    : 'Download queued'
                  : '';
            const dlIcon: keyof typeof Ionicons.glyphMap = !dl
              ? 'download-outline'
              : dl.status === 'queued'
                ? 'time-outline'
                : dl.status === 'downloading'
                  ? 'pause-circle-outline'
                  : dl.status === 'paused'
                    ? 'play-circle-outline'
                    : dl.status === 'error'
                      ? 'alert-circle-outline'
                      : 'checkmark-circle';
            const dlColor = !dl
              ? colors.muted
              : dl.status === 'error'
                ? colors.danger
                : colors.text;
            const dlA11yLabel = !dl
              ? `Download ${ep.title}`
              : isDownloading
                ? `Downloading ${ep.title}, ${dlPct}%`
                : isPaused
                  ? `Paused ${ep.title}, ${dlPct}%`
                  : isQueued
                    ? `Download queued for ${ep.title}`
                    : dl.status === 'error'
                      ? `Download failed for ${ep.title}`
                      : `${ep.title} downloaded`;
            const epCode =
              ep.episode != null
                ? `E${String(ep.episode).padStart(2, '0')}`
                : isExtraEpisode(ep)
                  ? String(idx + 1).padStart(2, '0')
                  : formatEpisodeCode(ep.season, ep.episode);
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
                      {ep.title}
                    </Text>
                    {meta ? (
                      <Text style={[styles.epMeta, { color: colors.muted }]}>{meta}</Text>
                    ) : null}
                    {dlStatusText ? (
                      <Text style={[styles.epDlMeta, { color: colors.muted }]} numberOfLines={1}>
                        {dlStatusText}
                      </Text>
                    ) : null}
                    {isDownloading || isPaused ? (
                      <View style={[styles.epDlTrack, { backgroundColor: colors.active }]}>
                        <View
                          style={[
                            styles.epProgressFill,
                            {
                              width: `${dlPct}%`,
                              backgroundColor: isDownloading ? colors.text : colors.muted,
                            },
                          ]}
                        />
                      </View>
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

                {p ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${ep.title} from watch history`}
                    hitSlop={6}
                    onPress={() => void clearProgress(ep.drive_file_id)}
                    style={styles.epIconBtn}
                  >
                    <Ionicons name="close" size={16} color={colors.muted} />
                  </Pressable>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={dlA11yLabel}
                  hitSlop={6}
                  onPress={() => handleEpisodeDownload(ep)}
                  style={
                    isDownloading || isPaused
                      ? [styles.epDlPill, { borderColor: colors.borderStrong }]
                      : styles.epIconBtn
                  }
                >
                  <Ionicons
                    name={dlIcon}
                    size={isDownloading || isPaused ? 15 : 16}
                    color={dlColor}
                  />
                  {isDownloading || isPaused ? (
                    <Text style={[styles.epDlPct, { color: colors.text }]}>{dlPct}%</Text>
                  ) : null}
                </Pressable>

                {!offlineMode ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      liked ? `Remove ${ep.title} from My List` : `Add ${ep.title} to My List`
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
        </AnimatedPaneTransition>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  emptyWrap: { padding: 16, gap: 12 },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  hero: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'flex-start',
  },
  posterWrap: {
    width: 112,
    flexShrink: 0,
  },
  heroInfo: {
    flex: 1,
    gap: 6,
    minWidth: 0,
  },
  heroTitle: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  heroMeta: {
    fontSize: 12,
  },
  overview: {
    fontSize: 13,
    lineHeight: 19,
  },
  heroActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  ctaBtn: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    fontSize: 13,
    fontWeight: '600',
  },
  seasonTabs: {
    gap: 8,
    paddingVertical: 2,
  },
  seasonTab: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seasonTabText: {
    fontSize: 13,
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
    width: 36,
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
  epDlMeta: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  epDlTrack: {
    height: 2,
    borderRadius: 1,
    overflow: 'hidden',
    marginTop: 2,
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
  epDlPill: {
    height: 28,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginHorizontal: 2,
  },
  epDlPct: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  epIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
