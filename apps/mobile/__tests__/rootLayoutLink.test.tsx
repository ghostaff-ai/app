// The root layout notes the link the app was opened at before any guard can turn it away, and says when nobody is signed in.
import { render } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import RootLayout from '@/app/_layout';

jest.mock('../global.css', () => ({}));
const mockAuth = { session: null as object | null, loading: true };
const mockCalls: unknown[][] = [];
jest.mock('@/lib/hooks/useOpenedLink', () => ({
  useNoteLinks: () => mockCalls.push(['note']),
  useHeldLink: (...a: unknown[]) => mockCalls.push(a),
}));
const mockPass = ({ children }: { children: ReactNode }) => children;
jest.mock('@/lib/auth/AuthContext', () => ({ AuthProvider: (p: { children: ReactNode }) => mockPass(p), useAuth: () => mockAuth }));
jest.mock('@/lib/profile/ProfileContext', () => ({ ProfileProvider: (p: { children: ReactNode }) => mockPass(p) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ ActiveOrgProvider: (p: { children: ReactNode }) => mockPass(p) }));
jest.mock('@/lib/hooks/useErrorLog', () => ({ useErrorLog: () => {} }));
jest.mock('@/components/UpdateGate', () => ({ UpdateGate: (p: { children: ReactNode }) => mockPass(p) }));
jest.mock('@/lib/player', () => ({ PlayerProvider: (p: { children: ReactNode }) => mockPass(p) }));
jest.mock('@/lib/push/PushProvider', () => ({ PushProvider: (p: { children: ReactNode }) => mockPass(p) }));
jest.mock('@/lib/share/incoming', () => ({ IncomingShareProvider: (p: { children: ReactNode }) => mockPass(p) }));
jest.mock('@/lib/share/ShareTargetsSync', () => ({ ShareTargetsSync: () => null }));
jest.mock('@/lib/keyboard', () => ({ KeyboardRoot: (p: { children: ReactNode }) => mockPass(p) }));
jest.mock('@/components/ConnectionLine', () => ({ ConnectionLine: (p: { children: ReactNode }) => mockPass(p) }));
jest.mock('@/lib/supabase', () => ({ isConfigured: true, supabase: {} }));
jest.mock('@/components/ui', () => ({ Loading: () => null, Notice: () => null }));
jest.mock('@/components/CrashScreen', () => ({ CrashScreen: () => null }));
jest.mock('@expo-google-fonts/rubik', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));
jest.mock('expo-router', () => {
  const Stack = ({ children }: { children: ReactNode }) => children;
  Stack.Protected = () => null;
  Stack.Screen = () => null;
  return { Stack, DarkTheme: { colors: {} }, DefaultTheme: { colors: {} }, ThemeProvider: ({ children }: { children: ReactNode }) => children };
});

const seen = async () => {
  mockCalls.length = 0;
  await render(<RootLayout />);
  return mockCalls;
};

it('notes the link while the stored session is still being read, and decides nothing yet', async () => {
  Object.assign(mockAuth, { session: null, loading: true });
  expect((await seen()).slice(0, 2)).toEqual([['note'], [null, null]]);
});

it('holds it for nobody signed out, and for the person once they are in', async () => {
  Object.assign(mockAuth, { session: null, loading: false });
  expect(await seen()).toContainEqual(['out', null]);
  Object.assign(mockAuth, { session: { user: { id: 'ana' } }, loading: false });
  expect(await seen()).toContainEqual(['loading', 'ana']);
});
