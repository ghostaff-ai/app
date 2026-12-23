// The line on top of every screen while the app can't reach the service: its words, that screens under it stay as
// they were, and that the lists kept in cache.ts are read again when it goes.
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { ConnectionLine } from '@/components/ConnectionLine';
import { useCached } from '@/lib/cache';
import { connection } from '@/lib/connection';

jest.mock('@/lib/env', () => ({ supabaseUrl: 'https://db', supabaseAnonKey: 'anon', engineUrl: 'https://engine' }));
const mockAuth = { session: { user: { id: 'ana' } } as object | null };
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => mockAuth }));

const real = globalThis.fetch;
let up: boolean;
let engineUp: boolean;
const mounted = jest.fn();
function Screen() {
  useEffect(() => mounted(), []);
  return <Text>Equipo</Text>;
}
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const lose = async () => {
  up = false;
  await act(async () => connection.doubt());
  await pass(5_000);
};

beforeEach(() => {
  jest.useFakeTimers();
  up = true;
  engineUp = false;
  mounted.mockClear();
  mockAuth.session = { user: { id: 'ana' } };
  globalThis.fetch = (async (url: string) => {
    if (!(up || (engineUp && url.startsWith('https://engine')))) throw new TypeError('Failed to fetch');
    return { status: 200 };
  }) as unknown as typeof fetch;
});
afterEach(async () => {
  await act(async () => connection.reached());
  globalThis.fetch = real;
  jest.useRealTimers();
});

const tree = (
  <ConnectionLine>
    <Screen />
  </ConnectionLine>
);

it('comes and goes over a screen that is not drawn anew, and is said aloud once each time', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
  await render(tree);
  expect(screen.queryByTestId('connection-line')).toBeNull();
  expect(say).not.toHaveBeenCalled();
  await lose();
  expect(screen.getByText('Sin conexión. Esto puede no estar al día.')).toBeTruthy();
  up = true;
  await pass(5_000);
  expect(screen.queryByTestId('connection-line')).toBeNull();
  expect(say.mock.calls.map((c) => c[0])).toEqual(['Sin conexión. Esto puede no estar al día.', 'Ya hay conexión.']);
  expect(mounted).toHaveBeenCalledTimes(1);
});

it('does not blame the network when the engine still answers', async () => {
  engineUp = true;
  await render(tree);
  await lose();
  expect(screen.getByText('Ghostaff no responde. Esto puede no estar al día.')).toBeTruthy();
});

it('says nothing of old data to someone signed out', async () => {
  mockAuth.session = null;
  await render(tree);
  await lose();
  expect(screen.getByText('Sin conexión.')).toBeTruthy();
});

it('has the lists on screen read again when it goes', async () => {
  const fetch = jest.fn(async () => ['a']);
  await renderHook(() => useCached<string[]>('k', fetch, []));
  await pass(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  await lose();
  up = true;
  await pass(5_000);
  expect(fetch).toHaveBeenCalledTimes(2);
});
