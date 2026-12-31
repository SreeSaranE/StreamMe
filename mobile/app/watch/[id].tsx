import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState } from '@/components/EmptyState';
import { NativePlayer } from '@/components/player/NativePlayer';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useDownloads } from '@/context/DownloadsContext';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { decodeParam } from '@/lib/navigation';

export default function WatchScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const fileId = decodeParam(id);
  const { movies, progress, favorites, ready } = useLibrary();
  const { completedDownloads, getCompletedDownload } = useDownloads();
  const { prefs, colors } = usePreferences();

  const movie =
    movies.find((m) => m.drive_file_id === fileId) ?? getCompletedDownload(fileId)?.movie;
  const availableMovies = useMemo(
    () => (movies.length > 0 ? movies : completedDownloads.map((d) => d.movie)),
    [movies, completedDownloads],
  );

  if (!movie) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
        <ScreenHeader title="Player" />
        <View style={styles.emptyWrap}>
          <EmptyState
            title="Video not found"
            message="This item is no longer available in your library."
            actionLabel={ready ? 'Back to Home' : 'Back to Downloads'}
            onAction={() => router.replace(ready ? '/(tabs)' : '/downloads')}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <NativePlayer
        key={movie.drive_file_id}
        movie={movie}
        movies={availableMovies}
        saved={progress[movie.drive_file_id]}
        isFavorite={favorites.has(movie.drive_file_id)}
        prefs={prefs}
        onSelectMovie={(next) =>
          router.replace({ pathname: '/watch/[id]', params: { id: next.drive_file_id } })
        }
        onClose={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            router.replace(ready ? '/(tabs)' : '/downloads');
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  emptyWrap: { padding: 16 },
});
