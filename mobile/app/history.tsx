import { router } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { MovieGrid } from '@/components/MovieCard';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';

export default function HistoryScreen() {
  const {
    movies,
    progress,
    favorites,
    error,
    toggleFavorite,
    clearProgress,
  } = useLibrary();
  const { colors } = usePreferences();

  const list = useMemo(
    () =>
      movies
        .filter((m) => Boolean(progress[m.drive_file_id]))
        .sort((a, b) =>
          (progress[b.drive_file_id]?.updated_at ?? '').localeCompare(
            progress[a.drive_file_id]?.updated_at ?? '',
          ),
        ),
    [movies, progress],
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScreenHeader
        title="History"
        subtitle={list.length ? `${list.length} item${list.length === 1 ? '' : 's'}` : undefined}
      />

      <MovieGrid
        list={list}
        progress={progress}
        favorites={favorites}
        onFavorite={(m) => void toggleFavorite(m)}
        onClearProgress={(id) => void clearProgress(id)}
        ListHeaderComponent={error ? <ErrorBanner message={error} /> : null}
        ListEmptyComponent={
          <EmptyState
            title="No watch history yet"
            message="Movies and episodes you start playing will appear here."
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
});
