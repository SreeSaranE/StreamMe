import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  formatEpisodeCode,
  groupHistoryItems,
  isEpisode,
  isGroupFavorited,
  type HistorySeriesItem,
} from '@shared/catalog';
import type { Movie, Progress } from '@shared/types';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { MovieCard } from '@/components/MovieCard';
import { PosterImage } from '@/components/PosterImage';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { encodeParam } from '@/lib/navigation';

const GRID_PAD = 16;
const GRID_GAP = 12;

interface HistorySeriesCardProps {
  item: HistorySeriesItem;
  allSeriesEpisodes: Movie[];
  latestProgress?: Progress;
  favorites: Set<string>;
  width: number;
  onFavoriteGroup?: (groupMovies: Movie[]) => void;
  onClearSeries: (item: HistorySeriesItem) => void;
}

function HistorySeriesCard({
  item,
  allSeriesEpisodes,
  latestProgress,
  favorites,
  width,
  onFavoriteGroup,
  onClearSeries,
}: HistorySeriesCardProps) {
  const { colors } = usePreferences();
  const liked = isGroupFavorited(
    allSeriesEpisodes.length ? allSeriesEpisodes : item.episodes,
    favorites,
  );
  const count = item.episodes.length;
  const badge = `${count} watched`;
  const latestCode = formatEpisodeCode(item.latestEpisode.season, item.latestEpisode.episode);
  const metaParts: string[] = [];
  if (latestCode) metaParts.push(latestCode);
  metaParts.push(count === 1 && latestProgress?.completed ? 'Watched' : badge);
  const meta = metaParts.join(' · ');
  const pct =
    latestProgress && latestProgress.duration_seconds > 0
      ? Math.min(
          100,
          Math.round((latestProgress.position_seconds / latestProgress.duration_seconds) * 100),
        )
      : 0;

  return (
    <View style={[styles.card, { width }]}>
      <View style={styles.mediaWrap}>
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={`Open watch history for ${item.name}`}
          onPress={() =>
            router.push({
              pathname: '/history/[name]',
              params: { name: encodeParam(item.name) },
            })
          }
        >
          <PosterImage movie={item.posterMovie} fallbackTitle={item.name} />
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
          {latestProgress ? (
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${latestProgress.completed ? 100 : pct}%` },
                ]}
              />
            </View>
          ) : null}
        </ScalePressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.name} from watch history`}
          hitSlop={6}
          onPress={() => onClearSeries(item)}
          style={styles.removeBtn}
        >
          <Ionicons name="close" size={14} color="#ffffff" />
        </Pressable>

        {onFavoriteGroup ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              liked ? `Remove ${item.name} from My List` : `Add ${item.name} to My List`
            }
            hitSlop={6}
            onPress={() =>
              onFavoriteGroup(allSeriesEpisodes.length ? allSeriesEpisodes : item.episodes)
            }
            style={styles.favBtn}
          >
            <Ionicons name={liked ? 'heart' : 'heart-outline'} size={14} color="#ffffff" />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.info}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
          {meta}
        </Text>
      </View>
    </View>
  );
}

export default function HistoryScreen() {
  const {
    movies,
    progress,
    favorites,
    offlineMode,
    error,
    toggleFavorite,
    toggleFavoriteGroup,
    clearProgress,
    clearProgressGroup,
  } = useLibrary();
  const { colors } = usePreferences();
  const { width } = useWindowDimensions();

  const cols = width >= 900 ? 5 : width >= 640 ? 4 : width >= 360 ? 3 : 2;
  const cardWidth = Math.floor((width - GRID_PAD * 2 - GRID_GAP * (cols - 1)) / cols);

  const items = useMemo(() => groupHistoryItems(movies, progress), [movies, progress]);

  const seriesEpisodesMap = useMemo(() => {
    const map = new Map<string, Movie[]>();
    for (const m of movies) {
      if (!isEpisode(m) || !m.series_name?.trim()) continue;
      const key = m.series_name.trim().toLowerCase();
      const list = map.get(key) ?? [];
      list.push(m);
      map.set(key, list);
    }
    return map;
  }, [movies]);

  const handleClearSeries = (item: HistorySeriesItem) => {
    const count = item.episodes.length;
    Alert.alert(
      'Remove series from history?',
      `Clear watch history for ${count} episode${count === 1 ? '' : 's'} of "${item.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => void clearProgressGroup(item.episodes.map((e) => e.drive_file_id)),
        },
      ],
    );
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScreenHeader
        title="History"
        subtitle={items.length ? `${items.length} item${items.length === 1 ? '' : 's'}` : undefined}
      />

      <FlatList
        key={`history-grid-${cols}`}
        data={items}
        numColumns={cols}
        keyExtractor={(item) =>
          item.kind === 'series' ? `series:${item.name.toLowerCase()}` : `movie:${item.movie.drive_file_id}`
        }
        contentContainerStyle={styles.gridContent}
        columnWrapperStyle={cols > 1 ? styles.gridRow : undefined}
        ListHeaderComponent={error ? <ErrorBanner message={error} /> : undefined}
        ListEmptyComponent={
          <EmptyState
            title="No watch history yet"
            message="Movies and episodes you start playing will appear here."
            actionLabel="Back to Home"
            onAction={() => router.replace('/(tabs)')}
          />
        }
        renderItem={({ item }) => {
          if (item.kind === 'series') {
            return (
              <HistorySeriesCard
                item={item}
                allSeriesEpisodes={seriesEpisodesMap.get(item.name.toLowerCase()) ?? item.episodes}
                latestProgress={progress[item.latestEpisode.drive_file_id]}
                favorites={favorites}
                width={cardWidth}
                onFavoriteGroup={
                  offlineMode ? undefined : (groupMovies) => void toggleFavoriteGroup(groupMovies)
                }
                onClearSeries={handleClearSeries}
              />
            );
          }
          return (
            <MovieCard
              movie={item.movie}
              progress={progress[item.movie.drive_file_id]}
              liked={favorites.has(item.movie.drive_file_id)}
              width={cardWidth}
              onFavorite={offlineMode ? undefined : (m) => void toggleFavorite(m)}
              onClearProgress={(id) => void clearProgress(id)}
            />
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  gridContent: {
    padding: GRID_PAD,
    gap: GRID_GAP,
    paddingBottom: 28,
  },
  gridRow: {
    gap: GRID_GAP,
  },
  card: {
    gap: 6,
  },
  mediaWrap: {
    position: 'relative',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#ffffff',
  },
  favBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBtn: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 26,
    height: 26,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    left: 6,
    bottom: 9,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.72)',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '600',
  },
  info: {
    gap: 1,
    paddingHorizontal: 1,
  },
  title: {
    fontSize: 13,
    fontWeight: '500',
  },
  meta: {
    fontSize: 11,
  },
});
