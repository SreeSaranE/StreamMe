import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { groupBrowseItems, groupHistoryItems } from '@shared/catalog';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { OfflineBanner } from '@/components/OfflineBanner';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { getFolderIconName } from '@/lib/folderIcons';
import { encodeParam } from '@/lib/navigation';

export default function BrowseScreen() {
  const { folders, movies, progress, offlineMode, syncing, error, sync } = useLibrary();
  const { colors } = usePreferences();

  const historyCount = useMemo(
    () => groupHistoryItems(movies, progress).length,
    [movies, progress],
  );

  const folderSummaries = useMemo(
    () =>
      folders.map((folder) => {
        const folderMovies = movies.filter((m) => m.folder === folder);
        return {
          folder,
          itemCount: groupBrowseItems(folderMovies).length,
        };
      }),
    [folders, movies],
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.text }]}>Browse</Text>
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
        <OfflineBanner />
        <ErrorBanner message={error} />

        <Pressable
          onPress={() => router.push('/history')}
          style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <View style={styles.rowLeft}>
            <Ionicons name="time-outline" size={18} color={colors.text} />
            <Text style={[styles.rowTitle, { color: colors.text }]}>Watch History</Text>
          </View>
          <View style={styles.rowRight}>
            <Text style={[styles.rowMeta, { color: colors.muted }]}>{historyCount}</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </View>
        </Pressable>

        <Text style={[styles.sectionLabel, { color: colors.muted }]}>Folders</Text>

        {folderSummaries.length ? (
          <View style={[styles.listCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {folderSummaries.map(({ folder, itemCount }, index) => (
              <Pressable
                key={folder}
                onPress={() =>
                  router.push({
                    pathname: '/folder/[name]',
                    params: { name: encodeParam(folder) },
                  })
                }
                style={[
                  styles.folderRow,
                  index > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
                ]}
              >
                <View style={styles.rowLeft}>
                  <Ionicons name={getFolderIconName(folder)} size={18} color={colors.muted} />
                  <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                    {folder}
                  </Text>
                </View>
                <View style={styles.rowRight}>
                  <Text style={[styles.rowMeta, { color: colors.muted }]}>{itemCount}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                </View>
              </Pressable>
            ))}
          </View>
        ) : (
          <EmptyState
            title={offlineMode ? 'No downloaded folders' : 'No folders yet'}
            message={
              offlineMode
                ? 'Downloaded videos organized in folders appear here. Pull to refresh when back online.'
                : 'Create subfolders inside your Google Drive media folder and sync.'
            }
            actionLabel={offlineMode ? 'Refresh' : 'Sync library'}
            onAction={() => void sync(false)}
          />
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
    justifyContent: 'center',
    borderBottomWidth: 1,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 28,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 6,
  },
  listCard: {
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 6,
    borderWidth: 1,
  },
  folderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '500',
    flexShrink: 1,
  },
  rowMeta: {
    fontSize: 13,
  },
});
