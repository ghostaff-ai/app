// The headings' font holds what is drawn, never what is read (app-speed.md, step 6): the session and the person's
// profile and organisations are asked for while it loads, and nothing shows until it is there.
import { render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import RootLayout from '@/app/_layout';

let mockFonts: [boolean, Error | null] = [false, null];
jest.mock('@expo-google-fonts/rubik', () => ({ useFonts: () => mockFonts }));
jest.mock('../global.css', () => ({}));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-router', () => {
  const { Text } = require('react-native');
  const Stack = ({ children }: { children: ReactNode }) => children;
  Stack.Protected = ({ guard, children }: { guard: boolean; children: ReactNode }) => (guard ? children : null);
  Stack.Screen = ({ name }: { name: string }) => <Text>{name}</Text>;
  return { Stack, ThemeProvider: ({ children }: { children: ReactNode }) => children, DarkTheme: { colors: {} }, DefaultTheme: { colors: {} } };
});
function mockThrough({ children }: { children: ReactNode }) {
  return children;
}
const mockReadsSession = jest.fn();
jest.mock('@/lib/auth/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => {
    mockReadsSession();
    return children;
  },
  useAuth: () => ({ session: { user: { id: 'ana' } }, loading: false }),
}));
const mockHeld = jest.fn();
jest.mock('@/lib/hooks/useOpenedLink', () => ({ useNoteLinks: () => {}, useHeldLink: (...a: unknown[]) => mockHeld(...a) }));
jest.mock('@/lib/profile/ProfileContext', () => ({ ProfileProvider: mockThrough }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ ActiveOrgProvider: mockThrough, useActiveOrg: () => ({ active: null }) }));
jest.mock('@/lib/hooks/useErrorLog', () => ({ useErrorLog: () => {} }));
jest.mock('@/components/UpdateGate', () => ({ UpdateGate: mockThrough }));
jest.mock('@/lib/player', () => ({ PlayerProvider: mockThrough }));
jest.mock('@/lib/push/PushProvider', () => ({ PushProvider: mockThrough }));
jest.mock('@/lib/share/incoming', () => ({ IncomingShareProvider: mockThrough }));
jest.mock('@/lib/share/ShareTargetsSync', () => ({ ShareTargetsSync: () => null }));
jest.mock('@/components/ConnectionLine', () => ({ ConnectionLine: mockThrough }));
jest.mock('@/lib/keyboard', () => ({ KeyboardRoot: mockThrough }));
jest.mock('@/lib/supabase', () => ({ isConfigured: true }));
jest.mock('@/components/CrashScreen', () => ({ CrashScreen: () => null }));

it('reads the session while the font loads, and draws once it is there', async () => {
  const { rerender } = await render(<RootLayout />);
  expect(mockReadsSession).toHaveBeenCalled();
  expect(screen.queryByText('(app)')).toBeNull();
  // Nor is a link opened yet: its screen isn't there.
  expect(mockHeld).toHaveBeenLastCalledWith(null, 'ana');
  mockFonts = [true, null];
  await rerender(<RootLayout />);
  expect(screen.getByText('(app)')).toBeTruthy();
  expect(mockHeld).toHaveBeenLastCalledWith('loading', 'ana');
});
