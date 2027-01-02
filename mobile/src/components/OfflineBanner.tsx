import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';

export function useHasOfflineBanner(): boolean {
  const { offlineMode, isConnected, offlinePromptDismissed } = useLibrary();
  return offlineMode || (!isConnected && offlinePromptDismissed);
}

interface OfflineBannerProps {
  style?: StyleProp<ViewStyle>;
}

export function OfflineBanner({ style }: OfflineBannerProps) {
  const {
    offlineMode,
    isConnected,
    offlinePromptDismissed,
    offlineNotice,
    syncing,
    sync,
    enterOfflineMode,
  } = useLibrary();
  const { colors } = usePreferences();

  if (offlineMode) {
    return (
      <View
        style={[
          styles.banner,
          { backgroundColor: colors.surface, borderColor: colors.borderStrong },
          style,
        ]}
      >
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Ionicons
              name={isConnected ? 'wifi-outline' : 'cloud-offline-outline'}
              size={16}
              color={colors.text}
            />
            <Text style={[styles.text, { color: colors.text }]} numberOfLines={2}>
              {isConnected
                ? 'Back online · Pull to refresh to go online'
                : 'Offline mode · Showing downloaded content'}
            </Text>
          </View>
          <Pressable
            disabled={syncing}
            onPress={() => void sync(false)}
            style={[
              styles.btn,
              {
                backgroundColor: colors.invBg,
                borderColor: colors.invBg,
                opacity: syncing ? 0.65 : 1,
              },
            ]}
          >
            {syncing ? (
              <ActivityIndicator size="small" color={colors.invFg} />
            ) : (
              <Text style={[styles.btnText, { color: colors.invFg }]}>
                {isConnected ? 'Go online' : 'Refresh'}
              </Text>
            )}
          </Pressable>
        </View>
        {!syncing && offlineNotice ? (
          <Text style={[styles.notice, { color: colors.muted }]} numberOfLines={2}>
            {offlineNotice}
          </Text>
        ) : null}
      </View>
    );
  }

  if (!isConnected && offlinePromptDismissed) {
    return (
      <View
        style={[
          styles.banner,
          { backgroundColor: colors.surface, borderColor: colors.borderStrong },
          style,
        ]}
      >
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Ionicons name="cloud-offline-outline" size={16} color={colors.text} />
            <Text style={[styles.text, { color: colors.text }]} numberOfLines={1}>
              You&apos;re offline
            </Text>
          </View>
          <Pressable
            onPress={enterOfflineMode}
            style={[styles.btn, { backgroundColor: colors.invBg, borderColor: colors.invBg }]}
          >
            <Text style={[styles.btnText, { color: colors.invFg }]}>Offline mode</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  banner: {
    borderRadius: 6,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  textWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  text: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  notice: {
    fontSize: 12,
    lineHeight: 16,
  },
  btn: {
    minWidth: 74,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
