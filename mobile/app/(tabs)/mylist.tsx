import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getMyListItems } from '@shared/catalog';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { BrowseGrid } from '@/components/MovieCard';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';

export default function MyListScreen() {
  const {
    movies,
    progress,
    favorites,
    syncing,
    error,
    sync,
    toggleFavorite,
    toggleFavoriteGroup,
  } = useLibrary();
  const { colors } = usePreferences();

  const items = useMemo(() => getMyListItems(movies, favorites), [movies, favorites]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.text }]}>My List</Text>
      </View>

      <BrowseGrid
        items={items}
        progress={progress}
        favorites={favorites}
        onFavorite={(m) => void toggleFavorite(m)}
        onFavoriteGroup={(group) => void toggleFavoriteGroup(group)}
        refreshing={syncing}
        onRefresh={() => void sync(false)}
        ListHeaderComponent={error ? <ErrorBanner message={error} /> : null}
        ListEmptyComponent={
          <EmptyState
            title="Your list is empty"
            message="Save movies, series, or collections with the heart button to find them here."
          />
        }
      />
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
});
