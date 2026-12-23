import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';
import { AppleButton } from '@/components/auth/AppleButton';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { AuthProvider, useAuth } from '@/lib/auth/AuthContext';
import { WrongAccount } from '@/lib/auth/errors';

// Proving again that it is you (Borrar mi cuenta): another person's Google or Apple account is refused before
// it opens a session, and ending the other sessions leaves this one alone.

const token = (sub: string) => `h.${btoa(JSON.stringify({ sub, email: `${sub}@example.com`, email_verified: true }))}.s`;
const mockOpen = jest.fn();
const mockSignOut = jest.fn();
const mockUser = { id: 'u1', email: 'ana@example.com', identities: [{ provider: 'google', id: 'ana', identity_data: { sub: 'ana' } }, { provider: 'apple', id: 'ana', identity_data: { sub: 'ana' } }] };
jest.mock('@/lib/supabase', () => ({
  storedSession: async () => null,
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: mockUser } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      startAutoRefresh: () => {},
      stopAutoRefresh: () => {},
      signInWithIdToken: (a: unknown) => mockOpen(a),
      signOut: (a: unknown) => mockSignOut(a),
      updateUser: async () => ({ error: null }),
    },
  },
}));
jest.mock('@/lib/auth/nonce', () => ({ makeNonce: async () => ({ raw: 'n', hashed: 'h' }) }));
const google: string[] = [];
let mockPicked: string;
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: () => {},
    hasPlayServices: async () => true,
    signOut: async () => void google.push('forget'),
    signIn: async () => {
      google.push('ask');
      return { type: 'success', data: { idToken: mockPicked } };
    },
  },
  isCancelledResponse: () => false,
  isErrorWithCode: () => false,
  statusCodes: {},
}));
jest.mock('expo-apple-authentication', () => ({
  isAvailableAsync: async () => true,
  signInAsync: async () => ({ identityToken: mockPicked, fullName: null }),
  AppleAuthenticationScope: {},
  AppleAuthenticationButtonType: {},
  AppleAuthenticationButtonStyle: {},
  AppleAuthenticationButton: ({ onPress }: { onPress: () => void }) => {
    const { Text: T } = require('react-native');
    return <T onPress={onPress}>Apple</T>;
  },
}));

let failed: unknown;
const run = (work: () => Promise<void>) => void work().catch((e: unknown) => (failed = e));
function Elsewhere() {
  const { signOutElsewhere } = useAuth();
  return <Text onPress={() => run(signOutElsewhere)}>Fuera</Text>;
}
const open = async (again: boolean) => {
  await render(
    <AuthProvider>
      <GoogleButton again={again} onSignIn={run} />
      <AppleButton again={again} onSignIn={run} />
      <Elsewhere />
    </AuthProvider>,
  );
  await act(async () => {});
};
const press = (what: string) => act(async () => void fireEvent.press(screen.getByText(what)));

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'ios';
  google.length = 0;
  failed = undefined;
  mockOpen.mockResolvedValue({ error: null });
  mockSignOut.mockResolvedValue({ error: null });
});

it.each(['Continuar con Google', 'Apple'])('%s: another person’s account opens no session', async (button) => {
  mockPicked = token('otra');
  await open(true);
  await press(button);
  expect(failed).toBeInstanceOf(WrongAccount);
  expect(mockOpen).not.toHaveBeenCalled();
});

it.each(['Continuar con Google', 'Apple'])('%s: their own goes on', async (button) => {
  mockPicked = token('ana');
  await open(true);
  await press(button);
  expect(failed).toBeUndefined();
  expect(mockOpen).toHaveBeenCalledWith(expect.objectContaining({ token: mockPicked }));
});

it('asks which Google account again, never the one it remembers; a plain sign-in keeps it', async () => {
  mockPicked = token('ana');
  await open(true);
  await press('Continuar con Google');
  expect(google).toEqual(['forget', 'ask']);
  await screen.unmount();
  google.length = 0;
  await open(false);
  await press('Continuar con Google');
  expect(google).toEqual(['ask']);
});

it('ends the other sessions, not this one', async () => {
  await open(true);
  await press('Fuera');
  expect(mockSignOut).toHaveBeenCalledWith({ scope: 'others' });
});
