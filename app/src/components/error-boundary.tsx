/**
 * Never a red or blank screen. If a screen crashes while drawing:
 * "Something went wrong" + Try again (draws it again) + Send report (mail or share sheet).
 * The report holds only the error, the top of the stack, the app version and the platform:
 * no names, emails, ids or tokens.
 *
 * Used three ways (see app/_layout.tsx): Expo Router's exported ErrorBoundary for the root
 * layout, its per-screen boundary (unstable_settings.screenErrorBoundary) so one broken
 * screen keeps the rest of the app, and the AppErrorBoundary class around the navigator.
 */
import Constants from 'expo-constants';
import { Component, type ErrorInfo, type PropsWithChildren } from 'react';
import { Linking, Platform, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SecButton } from '@/components/editor/ed-bits';
import { MainButton } from '@/components/brand/ui';
import { Color, Space, Type } from '@/constants/brand';

/** The support address from legal/privacy.md. */
const SUPPORT_EMAIL = 'duoreels.app@gmail.com';

/** Strip anything that looks like an email, token or long id before it leaves the phone. */
function scrub(s: string) {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/(access_token|refresh_token|apikey|token|key)=[^&\s]+/gi, '$1=[hidden]');
}

export function reportText(error: Error | null | undefined) {
  const stack = (error?.stack ?? '')
    .split('\n')
    .slice(0, 6)
    .map((l) => l.trim())
    .join('\n');
  return scrub(
    [
      `Error: ${error?.name ?? 'Error'}: ${error?.message ?? 'unknown'}`,
      stack && `Stack:\n${stack}`,
      `App: Duoreels ${Constants.expoConfig?.version ?? '?'}`,
      `Platform: ${Platform.OS} ${String(Platform.Version ?? '')}`,
      `Time: ${new Date().toISOString()}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
}

export async function sendReport(error: Error | null | undefined) {
  const body = reportText(error);
  const subject = 'Duoreels crash report';
  try {
    await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
  } catch {
    try {
      await Share.share({ title: subject, message: `${subject} (to ${SUPPORT_EMAIL})\n\n${body}` });
    } catch {
      // nothing more we can do
    }
  }
}

export function CrashScreen({ error, onRetry }: { error: Error | null | undefined; onRetry: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + Space.screenEdge }]}>
      <View style={styles.middle}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.line}>That screen tripped up. Your work is saved · try again.</Text>
      </View>
      <MainButton label="Try again" onPress={onRetry} />
      <SecButton label="Send report" icon="mail" onPress={() => sendReport(error)} style={{ marginTop: Space.rows }} />
    </View>
  );
}

/** Expo Router's boundary props ({ error, retry }). */
export function RouteErrorScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  return <CrashScreen error={error} onRetry={() => retry()} />;
}

export class AppErrorBoundary extends Component<PropsWithChildren, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('[crash]', error?.message, info.componentStack?.split('\n').slice(0, 4).join(' '));
    // Web: a page left open (or cached) from before a new version can't find its old files.
    // Reload once to get the new version instead of showing this screen.
    if (Platform.OS === 'web' && typeof window !== 'undefined' && /loading (css )?chunk|dynamically imported module|importing a module script|failed to fetch|unable to resolve module|requiring unknown module/i.test(String(error?.message ?? ''))) {
      try {
        const k = 'duoreels.reloadedFor';
        if (sessionStorage.getItem(k) !== String(error.message)) {
          sessionStorage.setItem(k, String(error.message));
          window.location.reload();
        }
      } catch {}
    }
  }

  render() {
    if (this.state.error) return <CrashScreen error={this.state.error} onRetry={() => this.setState({ error: null })} />;
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black, paddingHorizontal: Space.screenEdge },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  title: { ...Type.heading, lineHeight: 26, color: Color.white, textAlign: 'center' },
  line: { ...Type.body, color: Color.text2, textAlign: 'center' },
});
