import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  filterAndSortBrowseItems,
  getContinueWatching,
  getMyListItems,
  getRecentlyAdded,
  groupBrowseItems,
} from '@shared/catalog';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { BrowseRow, MovieRow } from '@/components/MovieCard';
import { OfflineBanner } from '@/components/OfflineBanner';
import { useDownloads } from '@/context/DownloadsContext';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { encodeParam } from '@/lib/navigation';

export default function HomeScreen() {
  const {
    movies,
    progress,
    favorites,
    folders,
    offlineMode,
    syncing,
    error,
    sync,
    toggleFavorite,
    toggleFavoriteGroup,
    clearProgress,
  } = useLibrary();
  const { colors } = usePreferences();
  const { activeCount } = useDownloads();

  const continuing = useMemo(() => getContinueWatching(movies, progress), [movies, progress]);
  const myListItems = useMemo(
    () =>
      filterAndSortBrowseItems(getMyListItems(movies, favorites), {
        sort: 'title',
        filter: 'unwatched',
        progress,
      }),
    [movies, favorites, progress],
  );
  const recentlyAdded = useMemo(
    () => getRecentlyAdded(movies, 16, { filter: 'unwatched', progress }),
    [movies, progress],
  );
  const folderRows = useMemo(
    () =>
      folders.map((folder) => ({
        folder,
        items: filterAndSortBrowseItems(
          groupBrowseItems(movies.filter((m) => m.folder === folder)),
          { sort: 'title', filter: 'unwatched', progress },
        ),
      })),
    [folders, movies, progress],
  );
  const rootItems = useMemo(
    () =>
      filterAndSortBrowseItems(
        groupBrowseItems(movies.filter((m) => !m.folder)),
        { sort: 'title', filter: 'unwatched', progress },
      ),
    [movies, progress],
  );

  const hasVisibleRows =
    continuing.length > 0 ||
    (!offlineMode && recentlyAdded.length > 0) ||
    (!offlineMode && myListItems.length > 0) ||
    folderRows.some((r) => r.items.length > 0) ||
    rootItems.length > 0;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.text }]}>StreamMe</Text>
        <View style={styles.topActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Downloads"
            hitSlop={8}
            onPress={() => router.push('/downloads')}
            style={styles.iconBtn}
          >
            <Ionicons name="download-outline" size={20} color={colors.text} />
            {activeCount > 0 ? (
              <View style={[styles.badgeDot, { backgroundColor: colors.text }]} />
            ) : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Watch History"
            hitSlop={8}
            onPress={() => router.push('/history')}
            style={styles.iconBtn}
          >
            <Ionicons name="time-outline" size={20} color={colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sync library"
            disabled={syncing}
            hitSlop={8}
            onPress={() => void sync(false)}
            style={styles.iconBtn}
          >
            {syncing ? (
              <ActivityIndicator size="small" color={colors.text} />
            ) : (
              <Ionicons name="refresh-outline" size={20} color={colors.text} />
            )}
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={syncing}
            onRefresh={() => void sync(false)}
            tintColor={colors.text}
          />
        }
      >
        <OfflineBanner style={styles.bannerInset} />

        {error ? (
          <View style={styles.padded}>
            <ErrorBanner message={error} />
          </View>
        ) : null}

        {!movies.length && !syncing ? (
          <View style={styles.padded}>
            {offlineMode ? (
              <EmptyState
                title="No downloaded videos"
                message="Downloaded movies and episodes appear here in Offline Mode. Pull to refresh when you're back online."
                actionLabel="Refresh"
                primary
                onAction={() => void sync(false)}
              />
            ) : (
              <EmptyState
                title="No videos yet"
                message="Add files to your Drive media folder."
                actionLabel="Sync library"
                primary
                onAction={() => void sync(false)}
              />
            )}
          </View>
        ) : hasVisibleRows ? (
          <>
            <MovieRow
              title="Continue Watching"
              list={continuing}
              progress={progress}
              favorites={favorites}
              onFavorite={offlineMode ? undefined : (m) => void toggleFavorite(m)}
              onClearProgress={(id) => void clearProgress(id)}
            />
            {!offlineMode ? (
              <BrowseRow
                title="Recently Added"
                items={recentlyAdded}
                progress={progress}
                favorites={favorites}
                onFavorite={(m) => void toggleFavorite(m)}
                onFavoriteGroup={(group) => void toggleFavoriteGroup(group)}
              />
            ) : null}
            {!offlineMode ? (
              <BrowseRow
                title="My List"
                items={myListItems}
                progress={progress}
                favorites={favorites}
                onFavorite={(m) => void toggleFavorite(m)}
                onFavoriteGroup={(group) => void toggleFavoriteGroup(group)}
              />
            ) : null}
            {folderRows.map(({ folder, items }) => (
              <BrowseRow
                key={folder}
                title={folder}
                items={items}
                progress={progress}
                favorites={favorites}
                onFavorite={offlineMode ? undefined : (m) => void toggleFavorite(m)}
                onFavoriteGroup={
                  offlineMode ? undefined : (group) => void toggleFavoriteGroup(group)
                }
                onPressHeader={() =>
                  router.push({
                    pathname: '/folder/[name]',
                    params: { name: encodeParam(folder) },
                  })
                }
              />
            ))}
            <BrowseRow
              title="Library"
              items={rootItems}
              progress={progress}
              favorites={favorites}
              onFavorite={offlineMode ? undefined : (m) => void toggleFavorite(m)}
              onFavoriteGroup={offlineMode ? undefined : (group) => void toggleFavoriteGroup(group)}
            />
          </>
        ) : (
          <View style={styles.padded}>
            <EmptyState
              title="All caught up"
              message="You have watched everything in your library."
              actionLabel="View History"
              onAction={() => router.push('/history')}
            />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    height: 52,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  content: {
    paddingTop: 16,
    paddingBottom: 28,
    gap: 22,
  },
  padded: {
    paddingHorizontal: 16,
  },
  bannerInset: {
    marginHorizontal: 16,
  },
});
