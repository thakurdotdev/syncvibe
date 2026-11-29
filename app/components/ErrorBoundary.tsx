import PressableScale from '@/components/ui/PressableScale';
import { colorPalettes } from '@/theme/color';
import React from 'react';
import { Appearance, StyleSheet, Text, View } from 'react-native';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Catches a crash anywhere below it. It sits above the theme provider (which may be what
 * failed), so it takes Mono's colours for the phone's light or dark setting directly.
 */
class ErrorBoundary extends React.Component<Props, State> {
  state: State = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('App crashed:', error, info);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      const scheme = Appearance.getColorScheme() === 'light' ? 'light' : 'dark';
      const colors = colorPalettes.mono[scheme];
      return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          <View
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}
          >
            <Text style={[styles.title, { color: colors.foreground }]}>Something went wrong</Text>
            <Text style={[styles.body, { color: colors.mutedForeground }]}>
              SyncVibe hit a problem it couldn&apos;t recover from. Trying again usually fixes it.
            </Text>

            <View style={[styles.errorContainer, { backgroundColor: colors.raised }]}>
              <Text style={[styles.errorText, { color: colors.mutedForeground }]} numberOfLines={6}>
                {this.state.error?.toString()}
              </Text>
            </View>

            <PressableScale
              style={[styles.button, { backgroundColor: colors.primary }]}
              onPress={() => this.setState({ hasError: false })}
              accessibilityRole='button'
            >
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>
                Try again
              </Text>
            </PressableScale>
          </View>
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
  },
  title: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
  body: { fontSize: 14.5, lineHeight: 20, marginTop: 6, marginBottom: 18 },
  errorContainer: {
    borderRadius: 10,
    padding: 12,
    width: '100%',
    marginBottom: 20,
  },
  errorText: { fontSize: 12.5, fontFamily: 'monospace' },
  button: {
    height: 48,
    borderRadius: 12,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
});

export default ErrorBoundary;
