import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  filterAndSortBrowseItems,
  groupBrowseItems,
  type BrowseFilter,
  type BrowseSort,
} from '@shared/catalog';
import { BrowseControls } from '@/components/BrowseControls';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { BrowseGrid } from '@/components/MovieCard';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { decodeParam } from '@/lib/navigation';

export default function FolderScreen() {
  const { name } = useLocalSearchParams<{ name?: string | string[] }>();
  const folder = decodeParam(name);
  const {
    movies,
    progress,
    favorites,
    offlineMode,
    syncing,
    error,
    sync,
    toggleFavorite,
    toggleFavoriteGroup,
  } = useLibrary();
  const { colors } = usePreferences();

  const [sort, setSort] = useState<BrowseSort>('title');
  const [filter, setFilter] = useState<BrowseFilter>('all');

  const allItems = useMemo(
    () => groupBrowseItems(movies.filter((m) => m.folder === folder)),
    [movies, folder],
  );
  const items = useMemo(
    () => filterAndSortBrowseItems(allItems, { sort, filter, progress }),
    [allItems, sort, filter, progress],
  );

  const countLabel = `${allItems.length} item${allItems.length === 1 ? '' : 's'}`;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScreenHeader title={folder || 'Folder'} subtitle={allItems.length ? countLabel : undefined} />

      <BrowseGrid
        items={items}
        progress={progress}
        favorites={favorites}
        onFavorite={offlineMode ? undefined : (m) => void toggleFavorite(m)}
        onFavoriteGroup={offlineMode ? undefined : (group) => void toggleFavoriteGroup(group)}
        refreshing={syncing}
        onRefresh={() => void sync(false)}
        ListHeaderComponent={
          offlineMode || error || allItems.length > 0 ? (
            <View style={styles.header}>
              <OfflineBanner />
              <ErrorBanner message={error} />
              {allItems.length > 0 ? (
                <BrowseControls
                  sort={sort}
                  filter={filter}
                  onSortChange={setSort}
                  onFilterChange={setFilter}
                />
              ) : null}
            </View>
          ) : null
        }
        ListEmptyComponent={
          allItems.length > 0 ? (
            <EmptyState
              title="All watched"
              message="No unwatched videos remain in this folder."
              actionLabel="Show all"
              onAction={() => setFilter('all')}
            />
          ) : (
            <EmptyState
              title="Folder is empty"
              message={
                offlineMode
                  ? 'No downloaded videos in this folder.'
                  : 'Add videos to this folder in Google Drive and refresh.'
              }
              actionLabel={offlineMode ? 'Refresh' : 'Sync library'}
              onAction={() => void sync(false)}
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { gap: 10 },
});
