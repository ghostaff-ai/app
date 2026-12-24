// Which space is on screen while the list of them is read again: the network's answer refreshes the list, it
// never undoes a choice made while it was on its way (a tapped push opens its own space, PushProvider.tsx).
import type { MyOrganization } from '@ghostaff/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { cacheWritten, setCacheOwner, writeCache } from '@/lib/cache';
import { ActiveOrgProvider, useActiveOrg } from '@/lib/org/ActiveOrgContext';

const STORAGE_KEY = 'ghostaff.activeOrgId';

let mockUser: string | null;
let answer: (orgs: MyOrganization[]) => void;
const mockList = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: mockUser ? { user: { id: mockUser } } : null }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ listMyOrganizations: (_: unknown, userId: string) => mockList(userId) }),
);

const org = (id: string) => ({ id, name: id, role: 'owner' }) as MyOrganization;
const [a, b, c] = [org('a'), org('b'), org('c')];
const settle = () => act(async () => {});
const wrapper = ({ children }: { children: ReactNode }) => <ActiveOrgProvider>{children}</ActiveOrgProvider>;

/** A launch as Ana with spaces A and B kept on the phone, A the one she left open; the network hasn't answered. */
async function launch() {
  writeCache('organizations', [a, b]);
  await cacheWritten();
  await AsyncStorage.setItem(STORAGE_KEY, 'a');
  // Nothing in memory, as in a new process.
  setCacheOwner(null);
  setCacheOwner('ana');
  const hook = await renderHook(() => useActiveOrg(), { wrapper });
  await settle();
  expect(hook.result.current.active?.id).toBe('a');
  return hook;
}

beforeEach(async () => {
  mockUser = 'ana';
  mockList.mockReset().mockImplementation(() => new Promise((r) => (answer = r)));
  setCacheOwner(null);
  await AsyncStorage.clear();
  setCacheOwner('ana');
});

it('stays in the space chosen while the network was answering', async () => {
  const { result } = await launch();
  await act(async () => result.current.choose('b'));
  expect(result.current.active?.id).toBe('b');
  await act(async () => answer([a, b, c]));
  expect(result.current.organizations).toHaveLength(3);
  expect(result.current.active?.id).toBe('b');
});

it('stays in the space chosen while a reload was answering', async () => {
  const { result } = await launch();
  await act(async () => answer([a, b]));
  await act(async () => result.current.reload());
  await act(async () => result.current.choose('b'));
  await act(async () => answer([a, b]));
  expect(result.current.active?.id).toBe('b');
});

it('falls back to the first when a reload says the person has left the space on screen', async () => {
  const { result } = await launch();
  await act(async () => result.current.choose('b'));
  await act(async () => answer([a, b]));
  await act(async () => result.current.reload());
  await act(async () => answer([c, a]));
  expect(result.current.active?.id).toBe('c');
});

it("starts another person from the phone's space, not from the one the previous person had on screen", async () => {
  const { result, rerender } = await launch();
  await act(async () => answer([a, b]));
  await act(async () => result.current.choose('b'));
  // What the phone remembers and what was on screen differ, so the test tells one from the other.
  await AsyncStorage.setItem(STORAGE_KEY, 'c');
  // Straight from one person to the next, with no signed-out moment between them.
  mockUser = 'berto';
  setCacheOwner('berto');
  await rerender({});
  await act(async () => answer([a, b, c]));
  expect(mockList).toHaveBeenLastCalledWith('berto');
  expect(result.current.active?.id).toBe('c');
});
