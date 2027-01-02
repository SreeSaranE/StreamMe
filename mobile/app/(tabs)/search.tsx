import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { groupBrowseItems } from '@shared/catalog';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { BrowseGrid } from '@/components/MovieCard';
import { OfflineBanner, useHasOfflineBanner } from '@/components/OfflineBanner';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';

export default function SearchScreen() {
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
  const showOfflineBanner = useHasOfflineBanner();
  const [query, setQuery] = useState('');

  const trimmed = query.trim();
  const items = useMemo(() => {
    if (!trimmed) return [];
    const q = trimmed.toLowerCase();
    const list = movies.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.folder.toLowerCase().includes(q) ||
        (m.collection_name?.toLowerCase().includes(q) ?? false) ||
        (m.series_name?.toLowerCase().includes(q) ?? false) ||
        (m.episode_title?.toLowerCase().includes(q) ?? false) ||
        (m.year != null && String(m.year).includes(q)),
    );
    return groupBrowseItems(list);
  }, [movies, trimmed]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.text }]}>Search</Text>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.borderStrong },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Title, series, collection, folder, or year"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={[styles.input, { color: colors.text }]}
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={() => setQuery('')}
            >
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <BrowseGrid
        items={items}
        progress={progress}
        favorites={favorites}
        onFavorite={offlineMode ? undefined : (m) => void toggleFavorite(m)}
        onFavoriteGroup={offlineMode ? undefined : (group) => void toggleFavoriteGroup(group)}
        refreshing={syncing}
        onRefresh={() => void sync(false)}
        ListHeaderComponent={
          showOfflineBanner || error ? (
            <View style={styles.header}>
              <OfflineBanner />
              {error ? <ErrorBanner message={error} /> : null}
            </View>
          ) : null
        }
        ListEmptyComponent={
          !trimmed ? (
            <EmptyState
              title="Search your library"
              message={
                offlineMode
                  ? 'Search downloaded movies, series, collections, or folders.'
                  : 'Type a movie title, series, collection, folder, or year above.'
              }
            />
          ) : (
            <EmptyState
              title="No matches"
              message={`No results found for “${trimmed}”.`}
              actionLabel="Clear search"
              onAction={() => setQuery('')}
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: 1,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  searchBox: {
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  header: {
    gap: 10,
  },
});
