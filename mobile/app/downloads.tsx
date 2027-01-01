import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  EXTRA_SEASON,
  formatEpisodeCode,
  groupCompletedDownloads,
  isEpisode,
  isExtraEpisode,
  type DownloadedSeriesGroup,
} from '@shared/catalog';
import { EmptyState } from '@/components/EmptyState';
import { PosterImage } from '@/components/PosterImage';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useDownloads } from '@/context/DownloadsContext';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { formatBytes, type DownloadRecord } from '@/lib/downloads';

function getDisplayTitle(record: DownloadRecord): string {
  const m = record.movie;
  if (isEpisode(m) && m.series_name) {
    const code = formatEpisodeCode(m.season, m.episode);
    return [m.series_name, code].filter(Boolean).join(' · ');
  }
  return m.title;
}

function getProgressFraction(record: DownloadRecord): number {
  if (!record.totalBytes || record.totalBytes <= 0) return 0;
  return Math.max(0, Math.min(1, record.bytesWritten / record.totalBytes));
}

function getCompletedMeta(record: DownloadRecord): string {
  const parts: string[] = [formatBytes(record.totalBytes)];
  const audioCount = Object.keys(record.audioTracks ?? {}).length;
  const subCount = Object.keys(record.subtitles ?? {}).length;
  if (audioCount > 0) parts.push(`+${audioCount} audio`);
  if (subCount > 0) parts.push(`${subCount} sub${subCount === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

function getActiveMeta(record: DownloadRecord): string {
  const pct = Math.round(getProgressFraction(record) * 100);
  const bytesLabel =
    record.totalBytes > 0
      ? `${formatBytes(record.bytesWritten)} / ${formatBytes(record.totalBytes)}`
      : formatBytes(record.bytesWritten);
  if (record.status === 'downloading') return `Downloading ${pct}% · ${bytesLabel}`;
  if (record.status === 'queued') return record.totalBytes > 0 ? `Queued · ${formatBytes(record.totalBytes)}` : 'Queued';
  if (record.status === 'paused') return `Paused ${pct}% · ${bytesLabel}`;
  return record.error || 'Download failed';
}

export default function DownloadsScreen() {
  const { progress, ready, loading, error, retry } = useLibrary();
  const {
    downloadsList,
    completedDownloads,
    totalBytesUsed,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    removeDownload,
    removeDownloads,
    removeAllDownloads,
  } = useDownloads();
  const { colors } = usePreferences();
  const [collapsedSeries, setCollapsedSeries] = useState<Record<string, boolean>>({});

  const inProgress = downloadsList.filter((d) => d.status !== 'completed');
  const completedGroups = useMemo(
    () => groupCompletedDownloads(completedDownloads),
    [completedDownloads],
  );
  const subtitle =
    completedDownloads.length > 0
      ? `${completedDownloads.length} video${completedDownloads.length === 1 ? '' : 's'} · ${formatBytes(totalBytesUsed)}`
      : undefined;

  const toggleSeriesCollapsed = (seriesKey: string) => {
    setCollapsedSeries((prev) => ({
      ...prev,
      [seriesKey]: !prev[seriesKey],
    }));
  };

  const confirmDeleteOne = (record: DownloadRecord) => {
    Alert.alert(
      'Remove download?',
      `Delete "${getDisplayTitle(record)}" (${formatBytes(record.totalBytes)}) from this device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void removeDownload(record.driveFileId),
        },
      ],
    );
  };

  const confirmDeleteSeries = (group: DownloadedSeriesGroup<DownloadRecord>) => {
    const count = group.episodes.length;
    const totalBytes = group.episodes.reduce((sum, r) => sum + (r.totalBytes || 0), 0);
    Alert.alert(
      'Remove series downloads?',
      `Delete all ${count} downloaded episode${count === 1 ? '' : 's'} of "${group.name}" (${formatBytes(totalBytes)}) from this device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void removeDownloads(group.episodes.map((r) => r.driveFileId)),
        },
      ],
    );
  };

  const confirmDeleteAll = () => {
    Alert.alert(
      'Delete all downloads?',
      `Remove all downloaded videos (${formatBytes(totalBytesUsed)}) from this device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete all',
          style: 'destructive',
          onPress: () => void removeAllDownloads(),
        },
      ],
    );
  };

  const headerRight =
    completedDownloads.length > 0 ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete all downloads"
        hitSlop={8}
        onPress={confirmDeleteAll}
        style={styles.headerActionBtn}
      >
        <Text style={[styles.headerActionText, { color: colors.danger }]}>Delete all</Text>
      </Pressable>
    ) : undefined;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      {ready ? (
        <ScreenHeader title="Downloads" subtitle={subtitle} right={headerRight} />
      ) : (
        <View style={[styles.offlineHeader, { borderBottomColor: colors.border }]}>
          <View style={styles.titleWrap}>
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
              Downloads
            </Text>
            {subtitle ? (
              <Text style={[styles.headerSubtitle, { color: colors.muted }]} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {headerRight}
        </View>
      )}

      <ScrollView contentContainerStyle={styles.content}>
        {!ready ? (
          <View
            style={[
              styles.offlineBanner,
              { backgroundColor: colors.surface, borderColor: colors.borderStrong },
            ]}
          >
            <View style={styles.offlineBannerRow}>
              <View style={styles.offlineTextWrap}>
                <Ionicons name="cloud-offline-outline" size={16} color={colors.text} />
                <Text style={[styles.offlineText, { color: colors.text }]} numberOfLines={2}>
                  Offline mode · Playing from device storage
                </Text>
              </View>
              <Pressable
                disabled={loading}
                onPress={retry}
                style={[
                  styles.retryBtn,
                  {
                    backgroundColor: colors.invBg,
                    borderColor: colors.invBg,
                    opacity: loading ? 0.65 : 1,
                  },
                ]}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={colors.invFg} />
                ) : (
                  <Text style={[styles.retryText, { color: colors.invFg }]}>Retry</Text>
                )}
              </Pressable>
            </View>
            {!loading && error ? (
              <Text style={[styles.offlineError, { color: colors.danger }]} numberOfLines={2}>
                {error}
              </Text>
            ) : null}
          </View>
        ) : null}

        {inProgress.length > 0 ? (
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.muted }]}>In Progress</Text>
            <View
              style={[
                styles.listBox,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {inProgress.map((record, idx) => {
                const title = getDisplayTitle(record);
                const subTitle = isEpisode(record.movie)
                  ? record.movie.episode_title || record.movie.title
                  : '';
                const pct = Math.round(getProgressFraction(record) * 100);
                const isError = record.status === 'error';
                const isDownloading = record.status === 'downloading';
                const isQueued = record.status === 'queued';

                return (
                  <View
                    key={record.driveFileId}
                    style={[
                      styles.row,
                      idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
                    ]}
                  >
                    <View style={styles.thumb}>
                      <PosterImage movie={record.movie} fallbackTitle={title} />
                    </View>

                    <View style={styles.rowBody}>
                      <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                        {title}
                      </Text>
                      {subTitle ? (
                        <Text style={[styles.rowSub, { color: colors.muted }]} numberOfLines={1}>
                          {subTitle}
                        </Text>
                      ) : null}
                      <Text
                        style={[
                          styles.rowMeta,
                          { color: isError ? colors.danger : colors.muted },
                        ]}
                        numberOfLines={2}
                      >
                        {getActiveMeta(record)}
                      </Text>
                      {!isError ? (
                        <View style={[styles.track, { backgroundColor: colors.active }]}>
                          <View
                            style={[
                              styles.fill,
                              { width: `${pct}%`, backgroundColor: colors.text },
                            ]}
                          />
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.rowActions}>
                      {isDownloading || isQueued ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Pause ${title}`}
                          hitSlop={6}
                          onPress={() => void pauseDownload(record.driveFileId)}
                          style={styles.iconBtn}
                        >
                          <Ionicons name="pause-outline" size={18} color={colors.text} />
                        </Pressable>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={isError ? `Retry ${title}` : `Resume ${title}`}
                          hitSlop={6}
                          onPress={() => resumeDownload(record.driveFileId)}
                          style={styles.iconBtn}
                        >
                          <Ionicons
                            name={isError ? 'refresh-outline' : 'play-outline'}
                            size={18}
                            color={colors.text}
                          />
                        </Pressable>
                      )}

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Cancel ${title}`}
                        hitSlop={6}
                        onPress={() => void cancelDownload(record.driveFileId)}
                        style={styles.iconBtn}
                      >
                        <Ionicons name="close" size={18} color={colors.muted} />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {completedGroups.length > 0 ? (
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.muted }]}>Downloaded</Text>
            <View style={styles.groupList}>
              {completedGroups.map((group) => {
                if (group.kind === 'movie') {
                  const record = group.item;
                  const title = getDisplayTitle(record);
                  const subTitle = isEpisode(record.movie)
                    ? record.movie.episode_title || record.movie.title
                    : '';
                  const p = progress[record.driveFileId];
                  const watchPct =
                    p && p.duration_seconds > 0
                      ? Math.min(100, Math.round((p.position_seconds / p.duration_seconds) * 100))
                      : 0;

                  return (
                    <View
                      key={`movie:${record.driveFileId}`}
                      style={[
                        styles.listBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.row}>
                        <Pressable
                          onPress={() =>
                            router.push({
                              pathname: '/watch/[id]',
                              params: { id: record.driveFileId },
                            })
                          }
                          style={styles.rowMain}
                        >
                          <View style={styles.thumb}>
                            <PosterImage movie={record.movie} fallbackTitle={title} />
                          </View>
                          <View style={styles.rowBody}>
                            <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                              {title}
                            </Text>
                            {subTitle ? (
                              <Text style={[styles.rowSub, { color: colors.muted }]} numberOfLines={1}>
                                {subTitle}
                              </Text>
                            ) : null}
                            <Text style={[styles.rowMeta, { color: colors.muted }]} numberOfLines={1}>
                              {getCompletedMeta(record)}
                            </Text>
                            {p ? (
                              <View style={[styles.track, { backgroundColor: colors.active }]}>
                                <View
                                  style={[
                                    styles.fill,
                                    {
                                      width: `${p.completed ? 100 : watchPct}%`,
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
                          accessibilityLabel={`Delete ${title}`}
                          hitSlop={6}
                          onPress={() => confirmDeleteOne(record)}
                          style={styles.iconBtn}
                        >
                          <Ionicons name="trash-outline" size={18} color={colors.muted} />
                        </Pressable>
                      </View>
                    </View>
                  );
                }

                const seriesKey = group.name.toLowerCase();
                const collapsed = Boolean(collapsedSeries[seriesKey]);
                const epCount = group.episodes.length;
                const totalBytes = group.episodes.reduce((sum, r) => sum + (r.totalBytes || 0), 0);
                const summaryParts: string[] = [];
                if (group.hasSeasonInfo) {
                  const regularSeasons = group.seasons.filter(
                    (s) => s.season !== null && s.season !== EXTRA_SEASON,
                  );
                  if (regularSeasons.length === 1) {
                    summaryParts.push(regularSeasons[0].label);
                  } else if (regularSeasons.length > 1) {
                    summaryParts.push(`${regularSeasons.length} seasons`);
                  }
                }
                const extraCount = group.episodes.filter((r) => isExtraEpisode(r.movie)).length;
                const regularEpCount = epCount - extraCount;
                if (regularEpCount > 0) {
                  summaryParts.push(
                    `${regularEpCount} episode${regularEpCount === 1 ? '' : 's'}`,
                  );
                }
                if (extraCount > 0) {
                  summaryParts.push(`${extraCount} extra${extraCount === 1 ? '' : 's'}`);
                }
                summaryParts.push(formatBytes(totalBytes));

                return (
                  <View
                    key={`series:${seriesKey}`}
                    style={[
                      styles.listBox,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <View style={styles.seriesHeaderRow}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${collapsed ? 'Expand' : 'Collapse'} ${group.name} downloads`}
                        accessibilityState={{ expanded: !collapsed }}
                        onPress={() => toggleSeriesCollapsed(seriesKey)}
                        style={styles.seriesHeaderMain}
                      >
                        <View style={styles.thumb}>
                          <PosterImage movie={group.posterItem.movie} fallbackTitle={group.name} />
                        </View>
                        <View style={styles.rowBody}>
                          <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                            {group.name}
                          </Text>
                          <Text style={[styles.rowMeta, { color: colors.muted }]} numberOfLines={1}>
                            {summaryParts.join(' · ')}
                          </Text>
                        </View>
                      </Pressable>

                      <View style={styles.rowActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Delete all downloaded episodes of ${group.name}`}
                          hitSlop={6}
                          onPress={() => confirmDeleteSeries(group)}
                          style={styles.iconBtn}
                        >
                          <Ionicons name="trash-outline" size={18} color={colors.muted} />
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={collapsed ? `Expand ${group.name}` : `Collapse ${group.name}`}
                          accessibilityState={{ expanded: !collapsed }}
                          hitSlop={6}
                          onPress={() => toggleSeriesCollapsed(seriesKey)}
                          style={styles.iconBtn}
                        >
                          <Ionicons
                            name={collapsed ? 'chevron-down' : 'chevron-up'}
                            size={18}
                            color={colors.muted}
                          />
                        </Pressable>
                      </View>
                    </View>

                    {!collapsed
                      ? group.seasons.map((seasonGroup, sIdx) => (
                          <View key={`${seriesKey}:${seasonGroup.label || `all-${sIdx}`}`}>
                            {seasonGroup.label ? (
                              <View
                                style={[
                                  styles.seasonHeader,
                                  {
                                    backgroundColor: colors.bg,
                                    borderTopColor: colors.border,
                                  },
                                ]}
                              >
                                <Text style={[styles.seasonLabel, { color: colors.muted }]}>
                                  {seasonGroup.label}
                                </Text>
                                <Text style={[styles.seasonCount, { color: colors.muted }]}>
                                  {seasonGroup.episodes.length} ep
                                </Text>
                              </View>
                            ) : null}

                            {seasonGroup.episodes.map((record, epIdx) => {
                              const epTitle = record.movie.episode_title || record.movie.title;
                              const epCode = seasonGroup.label
                                ? record.movie.episode != null
                                  ? `E${String(record.movie.episode).padStart(2, '0')}`
                                  : isExtraEpisode(record.movie)
                                    ? String(epIdx + 1).padStart(2, '0')
                                    : formatEpisodeCode(record.movie.season, record.movie.episode)
                                : formatEpisodeCode(record.movie.season, record.movie.episode) ||
                                  String(epIdx + 1).padStart(2, '0');
                              const p = progress[record.driveFileId];
                              const watchPct =
                                p && p.duration_seconds > 0
                                  ? Math.min(
                                      100,
                                      Math.round((p.position_seconds / p.duration_seconds) * 100),
                                    )
                                  : 0;

                              return (
                                <View
                                  key={record.driveFileId}
                                  style={[
                                    styles.episodeRow,
                                    { borderTopWidth: 1, borderTopColor: colors.border },
                                  ]}
                                >
                                  <Pressable
                                    onPress={() =>
                                      router.push({
                                        pathname: '/watch/[id]',
                                        params: { id: record.driveFileId },
                                      })
                                    }
                                    style={styles.episodeMain}
                                  >
                                    <Text style={[styles.epCode, { color: colors.muted }]}>
                                      {epCode || '—'}
                                    </Text>
                                    <View style={styles.rowBody}>
                                      <Text
                                        style={[styles.epTitle, { color: colors.text }]}
                                        numberOfLines={1}
                                      >
                                        {epTitle}
                                      </Text>
                                      <Text
                                        style={[styles.rowMeta, { color: colors.muted }]}
                                        numberOfLines={1}
                                      >
                                        {getCompletedMeta(record)}
                                      </Text>
                                      {p ? (
                                        <View
                                          style={[styles.track, { backgroundColor: colors.active }]}
                                        >
                                          <View
                                            style={[
                                              styles.fill,
                                              {
                                                width: `${p.completed ? 100 : watchPct}%`,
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
                                    accessibilityLabel={`Delete ${getDisplayTitle(record)}`}
                                    hitSlop={6}
                                    onPress={() => confirmDeleteOne(record)}
                                    style={styles.iconBtn}
                                  >
                                    <Ionicons
                                      name="trash-outline"
                                      size={17}
                                      color={colors.muted}
                                    />
                                  </Pressable>
                                </View>
                              );
                            })}
                          </View>
                        ))
                      : null}
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {inProgress.length === 0 && completedDownloads.length === 0 ? (
          <EmptyState
            title="No downloads yet"
            message="Tap Download on a movie or episode to save it for offline viewing."
            actionLabel={ready ? 'Back to Home' : 'Retry connection'}
            onAction={() => (ready ? router.replace('/(tabs)') : retry())}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  offlineHeader: {
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderBottomWidth: 1,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  headerActionBtn: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  headerActionText: {
    fontSize: 13,
    fontWeight: '500',
  },
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
  },
  offlineBanner: {
    borderRadius: 6,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  offlineBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  offlineTextWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  offlineText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  offlineError: {
    fontSize: 12,
    lineHeight: 16,
  },
  retryBtn: {
    minWidth: 62,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 12,
    fontWeight: '600',
  },
  section: {
    gap: 8,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  listBox: {
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
  },
  groupList: {
    gap: 10,
  },
  seriesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 8,
  },
  seriesHeaderMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minWidth: 0,
  },
  seasonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderTopWidth: 1,
  },
  seasonLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  seasonCount: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  episodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 8,
  },
  episodeMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minWidth: 0,
  },
  epCode: {
    fontSize: 12,
    fontWeight: '600',
    width: 44,
    fontVariant: ['tabular-nums'],
  },
  epTitle: {
    fontSize: 13,
    fontWeight: '500',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 12,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minWidth: 0,
  },
  thumb: {
    width: 48,
    flexShrink: 0,
  },
  rowBody: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 12,
  },
  rowMeta: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 4,
  },
  fill: {
    height: '100%',
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
