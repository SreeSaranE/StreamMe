import { StyleSheet, Text, View } from 'react-native';
import { usePreferences } from '@/context/PreferencesContext';

interface ErrorBannerProps {
  message: string;
}

export function ErrorBanner({ message }: ErrorBannerProps) {
  const { colors } = usePreferences();
  if (!message) return null;

  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: colors.surface, borderColor: colors.danger }]}
    >
      <Text style={[styles.text, { color: colors.danger }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 6,
    borderWidth: 1,
  },
  text: {
    fontSize: 13,
    lineHeight: 18,
  },
});
