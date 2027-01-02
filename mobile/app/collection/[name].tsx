import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  formatYearRange,
  isEpisode,
  isGroupFavorited,
  sortMoviesChronologically,
} from '@shared/catalog';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { MovieGrid } from '@/components/MovieCard';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { decodeParam } from '@/lib/navigation';

export default function CollectionScreen() {
  const { name } = useLocalSearchParams<{ name?: string | string[] }>();
  const collection = decodeParam(name);
  const {
    movies,
    progress,
    favorites,
    offlineMode,
    error,
    toggleFavorite,
    toggleFavoriteGroup,
  } = useLibrary();
  const { colors } = usePreferences();

  const key = collection.trim().toLowerCase();
  const list = useMemo(
    () =>
      sortMoviesChronologically(
        movies.filter((m) => !isEpisode(m) && m.collection_name?.trim().toLowerCase() === key),
      ),
    [movies, key],
  );

  const title = list[0]?.collection_name?.trim() || collection;
  const span = formatYearRange(list);
  const meta = list.length
    ? [span, `${list.length} movie${list.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
    : '';
  const collectionLiked = isGroupFavorited(list, favorites);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScreenHeader
        title={title || 'Collection'}
        subtitle={meta || undefined}
        right={
          !offlineMode && list.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: collectionLiked }}
              onPress={() => void toggleFavoriteGroup(list)}
              style={[
                styles.listBtn,
                collectionLiked
                  ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
                  : { backgroundColor: 'transparent', borderColor: colors.borderStrong },
              ]}
            >
              <Text
                style={[styles.listBtnText, { color: collectionLiked ? colors.invFg : colors.text }]}
              >
                {collectionLiked ? 'In My List' : 'My List'}
              </Text>
            </Pressable>
          ) : null
        }
      />

      <MovieGrid
        list={list}
        progress={progress}
        favorites={favorites}
        onFavorite={offlineMode ? undefined : (m) => void toggleFavorite(m)}
        ListHeaderComponent={error ? <ErrorBanner message={error} /> : null}
        ListEmptyComponent={
          <EmptyState
            title="Collection not found"
            message="No movies are currently in this collection."
            actionLabel="Back to Home"
            onAction={() => router.replace('/(tabs)')}
          />
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  listBtn: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
