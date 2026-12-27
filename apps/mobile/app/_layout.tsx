import '../global.css';
import '@/lib/animatedClassName';
import { Rubik_500Medium, Rubik_600SemiBold, useFonts } from '@expo-google-fonts/rubik';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ConnectionLine } from '@/components/ConnectionLine';
import { CrashScreen } from '@/components/CrashScreen';
import { Loading, Notice } from '@/components/ui';
import { UpdateGate } from '@/components/UpdateGate';
import { AuthProvider, useAuth } from '@/lib/auth/AuthContext';
import { startErrorLog } from '@/lib/errorLog';
import { useErrorLog } from '@/lib/hooks/useErrorLog';
import { useHeldLink, useNoteLinks } from '@/lib/hooks/useOpenedLink';
import { KeyboardRoot } from '@/lib/keyboard';
import { ActiveOrgProvider } from '@/lib/org/ActiveOrgContext';
import { PlayerProvider } from '@/lib/player';
import { ProfileProvider } from '@/lib/profile/ProfileContext';
import { PushProvider } from '@/lib/push/PushProvider';
import { IncomingShareProvider } from '@/lib/share/incoming';
import { ShareTargetsSync } from '@/lib/share/ShareTargetsSync';
import { isConfigured } from '@/lib/supabase';
import { colorVars, PALETTES, useScheme } from '@/lib/theme';
import { useLaunchAside, useLaunchStep } from '@/lib/waits';

// On the web, openAuthSessionAsync (Conexiones' «Conectar», the browser sign-in)
// opens a popup that lands back on the app. This hands that address to the tab
// that opened it and closes the popup; it must run when the module loads, before
// the router redirects and drops the query. On a phone it does nothing.
WebBrowser.maybeCompleteAuthSession();

// Before anything is drawn, so nothing fails unheard. Not while developing: Metro shows them, and they aren't people's.
if (!__DEV__) startErrorLog();

// A render crash anywhere in the app, before or after sign-in, lands here
// rather than on a blank screen (components/CrashScreen.tsx).
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <CrashScreen {...props} />;
}

export default function RootLayout() {
  // Headings are Rubik; until it loads (or if it fails) nothing is drawn, so
  // no screen jumps from the phone's face to Rubik. The session and what the
  // way in needs are read meanwhile.
  const [fontsLoaded, fontError] = useFonts({ Rubik_500Medium, Rubik_600SemiBold });
  const fontsReady = fontsLoaded || !!fontError;
  useLaunchStep('fonts', !fontsReady);
  // Light or dark follows the phone (app-design.md, decision 22): the colour
  // variables every Tailwind class reads, and the navigators' own backgrounds.
  const scheme = useScheme();
  const c = PALETTES[scheme];
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, primary: c.ink, background: c.surface, card: c.surface, text: c.ink, border: c.line, notification: c.waiting },
  };
  return (
    <SafeAreaProvider>
      <KeyboardRoot>
      <StatusBar style="auto" />
      <ThemeProvider value={navTheme}>
      <View style={[{ flex: 1, backgroundColor: c.surface }, colorVars(c)]}>
      {isConfigured ? (
        <AuthProvider>
          <ProfileProvider>
            <ActiveOrgProvider>
              <ShareTargetsSync />
              <PlayerProvider>
                <PushProvider>
                  <IncomingShareProvider>
                    <ConnectionLine>
                      <UpdateGate>
                        <Routes fontsReady={fontsReady} />
                      </UpdateGate>
                    </ConnectionLine>
                  </IncomingShareProvider>
                </PushProvider>
              </PlayerProvider>
            </ActiveOrgProvider>
          </ProfileProvider>
        </AuthProvider>
      ) : !fontsReady ? null : (
        <Notice
          title="Falta la configuración"
          body="Esta versión no sabe a qué servidor conectarse. Copia apps/mobile/.env.example a .env y rellénalo."
        />
      )}
      </View>
      </ThemeProvider>
      </KeyboardRoot>
    </SafeAreaProvider>
  );
}

function Routes({ fontsReady }: { fontsReady: boolean }) {
  const { session, loading } = useAuth();
  useLaunchStep('session', loading);
  useLaunchAside(!loading && !session);
  useNoteLinks();
  useErrorLog();
  // Signed in, the (app) layout follows the rest of the way in and opens it. Not before the fonts: there are no
  // screens to open it on yet.
  useHeldLink(loading || !fontsReady ? null : session ? 'loading' : 'out', session?.user.id ?? null);
  if (!fontsReady) return null;
  if (loading) return <Loading />;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      {/* SDK 58 sends a guarded route to the navigator's first open one, which for
          (auth) is "/(auth)", a path with no screen: say where to go instead. */}
      <Stack.Protected guard={!!session} redirectTo="/entrar">
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!session} redirectTo="/">
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* A person's own tool asking to sign in as them: opens with or without a session. */}
      <Stack.Screen name="autorizar" />
    </Stack>
  );
}
