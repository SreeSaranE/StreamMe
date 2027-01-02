import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatEpisodeCode, isEpisode } from '@shared/catalog';
import { formatDuration } from '@shared/playback';
import type { Movie, Progress } from '@shared/types';
import { ErrorBanner } from '@/components/ErrorBanner';
import { PosterImage } from '@/components/PosterImage';
import { useDownloads } from '@/context/DownloadsContext';
import { usePreferences } from '@/context/PreferencesContext';
import { formatBytes } from '@/lib/downloads';
import { encodeParam } from '@/lib/navigation';

interface PlayerDetailsProps {
  movie: Movie;
  duration: number;
  episodeCode: string;
  collectionCount: number;
  saved?: Progress;
  isFavorite: boolean;
  error: string;
  saveError: string;
  upNext: Movie[];
  onRetry?: () => void;
  onFavorite?: () => void;
  onMarkWatched: () => void;
  onSelectNext: (movie: Movie) => void;
}

export function PlayerDetails({
  movie,
  duration,
  episodeCode,
  collectionCount,
  saved,
  isFavorite,
  error,
  saveError,
  upNext,
  onRetry,
  onFavorite,
  onMarkWatched,
  onSelectNext,
}: PlayerDetailsProps) {
  const { colors } = usePreferences();
  const {
    getDownload,
    openDownloadModal,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    removeDownload,
  } = useDownloads();

  const download = getDownload(movie.drive_file_id);
  const downloadPct =
    download && download.totalBytes > 0
      ? Math.min(100, Math.round((download.bytesWritten / download.totalBytes) * 100))
      : 0;

  const handleDownloadPress = () => {
    if (!download) {
      openDownloadModal(movie);
      return;
    }
    if (download.status === 'queued') {
      Alert.alert('Download queued', movie.title, [
        { text: 'Keep waiting', style: 'cancel' },
        {
          text: 'Cancel download',
          style: 'destructive',
          onPress: () => void cancelDownload(movie.drive_file_id),
        },
      ]);
      return;
    }
    if (download.status === 'downloading') {
      Alert.alert('Downloading', `${downloadPct}% complete`, [
        { text: 'Continue', style: 'cancel' },
        { text: 'Pause', onPress: () => void pauseDownload(movie.drive_file_id) },
        {
          text: 'Cancel',
          style: 'destructive',
          onPress: () => void cancelDownload(movie.drive_file_id),
        },
      ]);
      return;
    }
    if (download.status === 'paused') {
      Alert.alert('Download paused', `${downloadPct}% complete`, [
        { text: 'Close', style: 'cancel' },
        { text: 'Resume', onPress: () => resumeDownload(movie.drive_file_id) },
        {
          text: 'Cancel',
          style: 'destructive',
          onPress: () => void cancelDownload(movie.drive_file_id),
        },
      ]);
      return;
    }
    if (download.status === 'error') {
      Alert.alert(
        'Download failed',
        download.error || 'Could not download this video.',
        [
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => void cancelDownload(movie.drive_file_id),
          },
          { text: 'Reconfigure', onPress: () => openDownloadModal(movie) },
          { text: 'Retry', onPress: () => resumeDownload(movie.drive_file_id) },
        ],
        { cancelable: true },
      );
      return;
    }
    Alert.alert(
      'Downloaded',
      `Saved on this device (${formatBytes(download.totalBytes)}).`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => void removeDownload(movie.drive_file_id),
        },
      ],
    );
  };

  const downloadIcon: keyof typeof Ionicons.glyphMap = !download
    ? 'download-outline'
    : download.status === 'queued'
      ? 'time-outline'
      : download.status === 'downloading'
        ? 'pause-circle-outline'
        : download.status === 'paused'
          ? 'play-circle-outline'
          : download.status === 'error'
            ? 'alert-circle-outline'
            : 'checkmark-circle';

  const downloadLabel = !download
    ? 'Download'
    : download.status === 'queued'
      ? 'Queued'
      : download.status === 'downloading'
        ? `${downloadPct}%`
        : download.status === 'paused'
          ? `Paused ${downloadPct}%`
          : download.status === 'error'
            ? 'Retry download'
            : 'Downloaded';

  const isDownloaded = download?.status === 'completed';

  const heading =
    isEpisode(movie) && movie.series_name
      ? [movie.series_name, episodeCode].filter(Boolean).join(' · ')
      : movie.title;
  const subTitle = isEpisode(movie) ? movie.episode_title || movie.title : '';
  const metaParts = [
    !isEpisode(movie) ? movie.year : null,
    formatDuration(duration || movie.duration_seconds),
    movie.folder || null,
  ].filter(Boolean);
  const overview = movie.overview || movie.series_overview || '';

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {error ? (
        <View style={styles.errorWrap}>
          <ErrorBanner message={error} />
          {onRetry ? (
            <Pressable
              onPress={onRetry}
              style={[
                styles.retryBtn,
                { backgroundColor: colors.invBg, borderColor: colors.invBg },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.invFg }]}>Retry</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {saveError ? <ErrorBanner message={saveError} /> : null}

      <View style={styles.titleBlock}>
        <Text style={[styles.title, { color: colors.text }]}>{heading}</Text>
        {subTitle ? <Text style={[styles.subtitle, { color: colors.text }]}>{subTitle}</Text> : null}
        {metaParts.length > 0 ? (
          <Text style={[styles.meta, { color: colors.muted }]}>{metaParts.join(' · ')}</Text>
        ) : null}
      </View>

      <View style={styles.chips}>
        {onFavorite ? (
          <Pressable
            onPress={onFavorite}
            style={[
              styles.chip,
              isFavorite
                ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
                : { backgroundColor: 'transparent', borderColor: colors.borderStrong },
            ]}
          >
            <Ionicons
              name={isFavorite ? 'heart' : 'heart-outline'}
              size={14}
              color={isFavorite ? colors.invFg : colors.text}
            />
            <Text style={[styles.chipText, { color: isFavorite ? colors.invFg : colors.text }]}>
              {isFavorite ? 'In My List' : 'My List'}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={onMarkWatched}
          style={[
            styles.chip,
            saved?.completed
              ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
              : { backgroundColor: 'transparent', borderColor: colors.borderStrong },
          ]}
        >
          <Ionicons
            name={saved?.completed ? 'checkmark-circle' : 'checkmark-circle-outline'}
            size={14}
            color={saved?.completed ? colors.invFg : colors.text}
          />
          <Text style={[styles.chipText, { color: saved?.completed ? colors.invFg : colors.text }]}>
            {saved?.completed ? 'Watched' : 'Mark watched'}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleDownloadPress}
          style={[
            styles.chip,
            isDownloaded
              ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
              : { backgroundColor: 'transparent', borderColor: colors.borderStrong },
          ]}
        >
          <Ionicons
            name={downloadIcon}
            size={14}
            color={isDownloaded ? colors.invFg : download?.status === 'error' ? colors.danger : colors.text}
          />
          <Text
            style={[
              styles.chipText,
              {
                color: isDownloaded
                  ? colors.invFg
                  : download?.status === 'error'
                    ? colors.danger
                    : colors.text,
              },
            ]}
          >
            {downloadLabel}
          </Text>
        </Pressable>

        {isEpisode(movie) && movie.series_name ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/series/[name]',
                params: { name: encodeParam(movie.series_name!) },
              })
            }
            style={[styles.chip, { borderColor: colors.borderStrong }]}
          >
            <Ionicons name="albums-outline" size={14} color={colors.text} />
            <Text style={[styles.chipText, { color: colors.text }]}>All episodes</Text>
          </Pressable>
        ) : !isEpisode(movie) && movie.collection_name && collectionCount >= 2 ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/collection/[name]',
                params: { name: encodeParam(movie.collection_name!) },
              })
            }
            style={[styles.chip, { borderColor: colors.borderStrong }]}
          >
            <Ionicons name="layers-outline" size={14} color={colors.text} />
            <Text style={[styles.chipText, { color: colors.text }]}>{movie.collection_name}</Text>
          </Pressable>
        ) : null}
      </View>

      {overview ? (
        <Text style={[styles.overview, { color: colors.muted }]}>{overview}</Text>
      ) : null}

      {upNext.length > 0 ? (
        <View style={styles.upNextSection}>
          <Text style={[styles.upNextHeading, { color: colors.text }]}>Up Next</Text>
          <FlatList
            data={upNext}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyExtractor={(m) => m.drive_file_id}
            contentContainerStyle={styles.upNextList}
            renderItem={({ item }) => {
              const label = isEpisode(item) ? item.series_name || item.title : item.title;
              const meta = isEpisode(item)
                ? [formatEpisodeCode(item.season, item.episode), item.episode_title || item.title]
                    .filter(Boolean)
                    .join(' · ')
                : [item.year, formatDuration(item.duration_seconds)].filter(Boolean).join(' · ');
              return (
                <Pressable
                  onPress={() => onSelectNext(item)}
                  style={({ pressed }) => [styles.upNextCard, { opacity: pressed ? 0.8 : 1 }]}
                >
                  <PosterImage movie={item} fallbackTitle={label} />
                  <Text style={[styles.upNextTitle, { color: colors.text }]} numberOfLines={1}>
                    {label}
                  </Text>
                  {meta ? (
                    <Text style={[styles.upNextMeta, { color: colors.muted }]} numberOfLines={1}>
                      {meta}
                    </Text>
                  ) : null}
                </Pressable>
              );
            }}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  errorWrap: {
    gap: 8,
    alignItems: 'flex-start',
  },
  retryBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    gap: 3,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '500',
  },
  meta: {
    fontSize: 13,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  overview: {
    fontSize: 14,
    lineHeight: 20,
  },
  upNextSection: {
    gap: 10,
    marginTop: 6,
  },
  upNextHeading: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  upNextList: {
    gap: 12,
  },
  upNextCard: {
    width: 124,
    gap: 5,
  },
  upNextTitle: {
    fontSize: 13,
    fontWeight: '500',
  },
  upNextMeta: {
    fontSize: 11,
  },
});
