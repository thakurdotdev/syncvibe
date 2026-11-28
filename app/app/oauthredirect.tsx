import { useTheme } from '@/context/ThemeContext';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

export default function OAuthRedirectHandler() {
  const router = useRouter();
  const { colors } = useTheme();

  useEffect(() => {
    // Redirect to the main page after handling the OAuth redirect
    const timer = setTimeout(() => {
      router.replace('/');
    }, 1000);

    return () => clearTimeout(timer);
  }, [router]);

  // The app's own background, so coming back from the browser doesn't flash black in light mode.
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ActivityIndicator color={colors.mutedForeground} />
      <Text style={[styles.text, { color: colors.mutedForeground }]}>Signing you in…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 },
  text: { fontSize: 14.5 },
});
