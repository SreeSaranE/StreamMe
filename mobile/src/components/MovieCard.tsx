import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  EXTRA_SEASON,
  formatEpisodeCode,
  formatYearRange,
  isEpisode,
  isExtraEpisode,
  isGroupFavorited,
  type BrowseItem,
  type CollectionItem,
  type SeriesItem,
} from '@shared/catalog';
import { formatDuration } from '@shared/playback';
import type { Movie, Progress } from '@shared/types';
import { usePreferences } from '@/context/PreferencesContext';
import { encodeParam } from '@/lib/navigation';
import { PosterImage } from './PosterImage';

const GRID_PAD = 16;
const GRID_GAP = 12;

function formatMovieMeta(m: Movie): string {
  if (isEpisode(m)) {
    const code = formatEpisodeCode(m.season, m.episode);
    return [code, m.episode_title || formatDuration(m.duration_seconds)]
      .filter(Boolean)
      .join(' · ');
  }
  return [m.year, formatDuration(m.duration_seconds)].filter(Boolean).join(' · ');
}

function getBrowseItemKey(item: BrowseItem): string {
  if (item.kind === 'collection') return `collection:${item.name}`;
  if (item.kind === 'series') return `series:${item.name}`;
  return `movie:${item.movie.drive_file_id}`;
}

interface MovieCardProps {
  movie: Movie;
  progress?: Progress;
  liked: boolean;
  width?: number;
  onFavorite: (movie: Movie) => void;
  onClearProgress?: (driveFileId: string) => void;
}

export function MovieCard({
  movie,
  progress,
  liked,
  width,
  onFavorite,
  onClearProgress,
}: MovieCardProps) {
  const { colors } = usePreferences();
  const pct =
    progress && progress.duration_seconds > 0
      ? Math.min(100, Math.round((progress.position_seconds / progress.duration_seconds) * 100))
      : 0;
  const displayTitle = isEpisode(movie) ? movie.series_name || movie.title : movie.title;
  const meta = formatMovieMeta(movie);

  return (
    <View style={[styles.card, width ? { width } : null]}>
      <View style={styles.mediaWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Play ${displayTitle}`}
          onPress={() =>
            router.push({ pathname: '/watch/[id]', params: { id: movie.drive_file_id } })
          }
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
        >
          <PosterImage movie={movie} fallbackTitle={displayTitle} />
          {progress ? (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progress.completed ? 100 : pct}%` }]} />
            </View>
          ) : null}
        </Pressable>

        {progress && onClearProgress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${displayTitle} from watch history`}
            hitSlop={6}
            onPress={() => onClearProgress(movie.drive_file_id)}
            style={styles.removeBtn}
          >
            <Ionicons name="close" size={14} color="#ffffff" />
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            liked ? `Remove ${displayTitle} from My List` : `Add ${displayTitle} to My List`
          }
          hitSlop={6}
          onPress={() => onFavorite(movie)}
          style={styles.favBtn}
        >
          <Ionicons name={liked ? 'heart' : 'heart-outline'} size={14} color="#ffffff" />
        </Pressable>
      </View>

      <View style={styles.info}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          {displayTitle}
        </Text>
        {meta ? (
          <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

interface CollectionCardProps {
  item: CollectionItem;
  liked: boolean;
  width?: number;
  onFavoriteGroup?: (movies: Movie[]) => void;
}

export function CollectionCard({ item, liked, width, onFavoriteGroup }: CollectionCardProps) {
  const { colors } = usePreferences();
  const count = item.movies.length;
  const countLabel = `${count} movie${count === 1 ? '' : 's'}`;
  const span = formatYearRange(item.movies);
  const meta = span ? `${span} · ${countLabel}` : countLabel;

  return (
    <View style={[styles.card, width ? { width } : null]}>
      <View style={styles.mediaWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${item.name} collection`}
          onPress={() =>
            router.push({
              pathname: '/collection/[name]',
              params: { name: encodeParam(item.name) },
            })
          }
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
        >
          <PosterImage movie={item.posterMovie} fallbackTitle={item.name} />
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{countLabel}</Text>
          </View>
        </Pressable>

        {onFavoriteGroup ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              liked ? `Remove ${item.name} from My List` : `Add ${item.name} to My List`
            }
            hitSlop={6}
            onPress={() => onFavoriteGroup(item.movies)}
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

interface SeriesCardProps {
  item: SeriesItem;
  liked: boolean;
  width?: number;
  onFavoriteGroup?: (movies: Movie[]) => void;
}

export function SeriesCard({ item, liked, width, onFavoriteGroup }: SeriesCardProps) {
  const { colors } = usePreferences();
  const regularSeasons = item.seasons.filter((s) => s !== EXTRA_SEASON).length;
  const extraCount = item.episodes.filter(isExtraEpisode).length;
  const regularEpCount = item.episodes.length - extraCount;
  const badge =
    regularSeasons > 1
      ? `${regularSeasons} seasons`
      : regularEpCount > 0
        ? `${regularEpCount} ep`
        : `${extraCount} extra`;

  const metaParts: string[] = [];
  if (regularSeasons > 1) {
    metaParts.push(`${regularSeasons} seasons`);
    metaParts.push(extraCount > 0 ? `${regularEpCount} ep` : `${regularEpCount} episodes`);
  } else if (regularEpCount > 0) {
    metaParts.push(`${regularEpCount} episode${regularEpCount === 1 ? '' : 's'}`);
  }
  if (extraCount > 0) {
    metaParts.push(`${extraCount} extra${extraCount === 1 ? '' : 's'}`);
  }
  const meta = metaParts.join(' · ');

  return (
    <View style={[styles.card, width ? { width } : null]}>
      <View style={styles.mediaWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${item.name} series`}
          onPress={() =>
            router.push({
              pathname: '/series/[name]',
              params: { name: encodeParam(item.name) },
            })
          }
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
        >
          <PosterImage movie={item.posterMovie} fallbackTitle={item.name} />
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        </Pressable>

        {onFavoriteGroup ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              liked ? `Remove ${item.name} from My List` : `Add ${item.name} to My List`
            }
            hitSlop={6}
            onPress={() => onFavoriteGroup(item.episodes)}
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
        {meta ? (
          <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

interface BrowseCardProps {
  item: BrowseItem;
  progress: Record<string, Progress>;
  favorites: Set<string>;
  width?: number;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup?: (movies: Movie[]) => void;
}

export function BrowseCard({
  item,
  progress,
  favorites,
  width,
  onFavorite,
  onFavoriteGroup,
}: BrowseCardProps) {
  if (item.kind === 'collection') {
    return (
      <CollectionCard
        item={item}
        liked={isGroupFavorited(item.movies, favorites)}
        width={width}
        onFavoriteGroup={onFavoriteGroup}
      />
    );
  }
  if (item.kind === 'series') {
    return (
      <SeriesCard
        item={item}
        liked={isGroupFavorited(item.episodes, favorites)}
        width={width}
        onFavoriteGroup={onFavoriteGroup}
      />
    );
  }
  return (
    <MovieCard
      movie={item.movie}
      progress={progress[item.movie.drive_file_id]}
      liked={favorites.has(item.movie.drive_file_id)}
      width={width}
      onFavorite={onFavorite}
    />
  );
}

interface RowHeaderProps {
  title: string;
  onPress?: () => void;
}

function RowHeader({ title, onPress }: RowHeaderProps) {
  const { colors } = usePreferences();
  if (!onPress) {
    return (
      <View style={styles.rowHeader}>
        <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
      </View>
    );
  }
  return (
    <Pressable onPress={onPress} style={styles.rowHeader}>
      <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  );
}

interface MovieRowProps {
  title: string;
  list: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onClearProgress?: (driveFileId: string) => void;
  onPressHeader?: () => void;
}

export function MovieRow({
  title,
  list,
  progress,
  favorites,
  onFavorite,
  onClearProgress,
  onPressHeader,
}: MovieRowProps) {
  const { width } = useWindowDimensions();
  if (!list.length) return null;
  const cardWidth = width >= 700 ? 156 : 132;

  return (
    <View style={styles.rowSection}>
      <RowHeader title={title} onPress={onPressHeader} />
      <FlatList
        data={list}
        keyExtractor={(m) => m.drive_file_id}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rowList}
        renderItem={({ item }) => (
          <MovieCard
            movie={item}
            progress={progress[item.drive_file_id]}
            liked={favorites.has(item.drive_file_id)}
            width={cardWidth}
            onFavorite={onFavorite}
            onClearProgress={onClearProgress}
          />
        )}
      />
    </View>
  );
}

interface BrowseRowProps {
  title: string;
  items: BrowseItem[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup?: (movies: Movie[]) => void;
  onPressHeader?: () => void;
}

export function BrowseRow({
  title,
  items,
  progress,
  favorites,
  onFavorite,
  onFavoriteGroup,
  onPressHeader,
}: BrowseRowProps) {
  const { width } = useWindowDimensions();
  if (!items.length) return null;
  const cardWidth = width >= 700 ? 156 : 132;

  return (
    <View style={styles.rowSection}>
      <RowHeader title={title} onPress={onPressHeader} />
      <FlatList
        data={items}
        keyExtractor={getBrowseItemKey}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rowList}
        renderItem={({ item }) => (
          <BrowseCard
            item={item}
            progress={progress}
            favorites={favorites}
            width={cardWidth}
            onFavorite={onFavorite}
            onFavoriteGroup={onFavoriteGroup}
          />
        )}
      />
    </View>
  );
}

function useGridLayout() {
  const { width } = useWindowDimensions();
  const cols = width >= 900 ? 5 : width >= 640 ? 4 : width >= 360 ? 3 : 2;
  const cardWidth = Math.floor((width - GRID_PAD * 2 - GRID_GAP * (cols - 1)) / cols);
  return { cols, cardWidth };
}

interface MovieGridProps {
  list: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onClearProgress?: (driveFileId: string) => void;
  ListHeaderComponent?: ReactElement | null;
  ListEmptyComponent?: ReactElement | null;
  refreshing?: boolean;
  onRefresh?: () => void;
}

export function MovieGrid({
  list,
  progress,
  favorites,
  onFavorite,
  onClearProgress,
  ListHeaderComponent,
  ListEmptyComponent,
  refreshing = false,
  onRefresh,
}: MovieGridProps) {
  const { cols, cardWidth } = useGridLayout();
  const { colors } = usePreferences();

  return (
    <FlatList
      key={`movie-grid-${cols}`}
      data={list}
      numColumns={cols}
      keyExtractor={(m) => m.drive_file_id}
      contentContainerStyle={styles.gridContent}
      columnWrapperStyle={cols > 1 ? styles.gridRow : undefined}
      ListHeaderComponent={ListHeaderComponent ?? undefined}
      ListEmptyComponent={ListEmptyComponent ?? undefined}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.text}
          />
        ) : undefined
      }
      renderItem={({ item }) => (
        <MovieCard
          movie={item}
          progress={progress[item.drive_file_id]}
          liked={favorites.has(item.drive_file_id)}
          width={cardWidth}
          onFavorite={onFavorite}
          onClearProgress={onClearProgress}
        />
      )}
    />
  );
}

interface BrowseGridProps {
  items: BrowseItem[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup?: (movies: Movie[]) => void;
  ListHeaderComponent?: ReactElement | null;
  ListEmptyComponent?: ReactElement | null;
  refreshing?: boolean;
  onRefresh?: () => void;
}

export function BrowseGrid({
  items,
  progress,
  favorites,
  onFavorite,
  onFavoriteGroup,
  ListHeaderComponent,
  ListEmptyComponent,
  refreshing = false,
  onRefresh,
}: BrowseGridProps) {
  const { cols, cardWidth } = useGridLayout();
  const { colors } = usePreferences();

  return (
    <FlatList
      key={`browse-grid-${cols}`}
      data={items}
      numColumns={cols}
      keyExtractor={getBrowseItemKey}
      contentContainerStyle={styles.gridContent}
      columnWrapperStyle={cols > 1 ? styles.gridRow : undefined}
      ListHeaderComponent={ListHeaderComponent ?? undefined}
      ListEmptyComponent={ListEmptyComponent ?? undefined}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.text}
          />
        ) : undefined
      }
      renderItem={({ item }) => (
        <BrowseCard
          item={item}
          progress={progress}
          favorites={favorites}
          width={cardWidth}
          onFavorite={onFavorite}
          onFavoriteGroup={onFavoriteGroup}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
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
    bottom: 6,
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
  rowSection: {
    gap: 10,
  },
  rowHeader: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  rowList: {
    paddingHorizontal: 16,
    gap: 12,
  },
  gridContent: {
    padding: GRID_PAD,
    gap: GRID_GAP,
    paddingBottom: 28,
  },
  gridRow: {
    gap: GRID_GAP,
  },
});
