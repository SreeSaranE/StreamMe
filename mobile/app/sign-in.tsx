import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';

export default function SignInScreen() {
  const { signingIn, authError, signInWithGoogle } = useAuth();
  const { colors } = usePreferences();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={[styles.mark, { backgroundColor: colors.invBg }]}>
          <Text style={[styles.markText, { color: colors.invFg }]}>S</Text>
        </View>
        <Text style={[styles.title, { color: colors.text }]}>StreamMe</Text>
        <Pressable
          disabled={signingIn}
          onPress={() => void signInWithGoogle()}
          style={[
            styles.button,
            { backgroundColor: colors.invBg, borderColor: colors.invBg, opacity: signingIn ? 0.6 : 1 },
          ]}
        >
          {signingIn ? (
            <ActivityIndicator size="small" color={colors.invFg} />
          ) : (
            <Text style={[styles.buttonText, { color: colors.invFg }]}>Continue with Google</Text>
          )}
        </Pressable>
        {authError ? (
          <Text style={[styles.error, { color: colors.danger }]}>{authError}</Text>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    padding: 28,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    gap: 16,
  },
  mark: {
    width: 40,
    height: 40,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: {
    fontSize: 20,
    fontWeight: '700',
  },
  title: {
    fontSize: 22,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  button: {
    width: '100%',
    height: 42,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  error: {
    fontSize: 13,
    textAlign: 'center',
  },
});
