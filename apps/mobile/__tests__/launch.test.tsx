// The way in doesn't wait for the network when the phone kept who the person is (app-speed.md, step 4): their
// profile, organisations and connections from last time let the app in at once, and the reads replace them.
import type { Connection, MyOrganization, Profile } from '@ghostaff/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { cacheWritten, setCacheOwner, useCached, writeCache } from '@/lib/cache';
import { useConnections } from '@/lib/hooks/useConnections';
import { useInbox } from '@/lib/hooks/useDecisions';
import { useRoutines } from '@/lib/hooks/useRoutines';
import { ActiveOrgProvider, useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { ProfileProvider, useProfile } from '@/lib/profile/ProfileContext';

let mockOrgs: () => Promise<MyOrganization[]>;
let mockProfile: () => Promise<Profile | null>;
let mockConnections: () => Promise<Connection[]>;
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } } }), accessToken: async () => 't' }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listMyOrganizations: () => mockOrgs(),
    getMyProfile: () => mockProfile(),
    listConnections: () => mockConnections(),
    listOpenDecisions: () => never(),
    listRoutines: () => never(),
  }),
);

const never = <T,>() => new Promise<T>(() => {});
const org = (id: string, name: string) => ({ id, name, role: 'owner' }) as MyOrganization;
const settle = () => act(async () => {});

/** A new launch: what was written is on the phone, and nothing is in memory. */
async function relaunch() {
  await cacheWritten();
  setCacheOwner(null);
  setCacheOwner('ana');
}

beforeEach(async () => {
  setCacheOwner(null);
  await AsyncStorage.clear();
  setCacheOwner('ana');
  mockOrgs = never;
  mockProfile = never;
  mockConnections = never;
});

describe('useCached ready', () => {
  it('is ready at once with what was kept, and after the first answer without it', async () => {
    writeCache('k', [1]);
    const kept = await renderHook(() => useCached<number[]>('k', never, []));
    expect(kept.result.current.ready).toBe(true);

    let answer!: (v: number[]) => void;
    const fresh = await renderHook(() => useCached<number[]>('other', () => new Promise((r) => (answer = r)), []));
    await settle();
    expect(fresh.result.current.ready).toBe(false);
    await act(async () => answer([2]));
    expect(fresh.result.current.ready).toBe(true);
  });
});

describe('the organisations', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <ActiveOrgProvider>{children}</ActiveOrgProvider>;

  it('open from the phone before the database answers, then follow it', async () => {
    writeCache('organizations', [org('o1', 'Órdago')]);
    await relaunch();
    let answer!: (v: MyOrganization[]) => void;
    mockOrgs = () => new Promise((r) => (answer = r));
    const { result } = await renderHook(() => useActiveOrg(), { wrapper });
    await settle();
    expect(result.current.loading).toBe(false);
    expect(result.current.active?.name).toBe('Órdago');
    await act(async () => answer([org('o1', 'Órdago SL')]));
    expect(result.current.active?.name).toBe('Órdago SL');
  });

  it('stay the same object when the database says the same', async () => {
    writeCache('organizations', [org('o1', 'Órdago')]);
    await relaunch();
    let answer!: (v: MyOrganization[]) => void;
    mockOrgs = () => new Promise((r) => (answer = r));
    const { result } = await renderHook(() => useActiveOrg(), { wrapper });
    await settle();
    const shown = result.current;
    expect(shown.active?.id).toBe('o1');
    await act(async () => answer([org('o1', 'Órdago')]));
    expect(result.current).toBe(shown);
  });

  it('stay on screen when the refresh fails', async () => {
    writeCache('organizations', [org('o1', 'Órdago')]);
    await relaunch();
    let fail!: (e: Error) => void;
    mockOrgs = () => new Promise((_, r) => (fail = r));
    const { result } = await renderHook(() => useActiveOrg(), { wrapper });
    await settle();
    await act(async () => fail(new Error('sin red')));
    expect(result.current.error).toBeNull();
    expect(result.current.active?.id).toBe('o1');
  });

  it('wait for the database when none were kept, and keep what it says for next time', async () => {
    let answer!: (v: MyOrganization[]) => void;
    mockOrgs = () => new Promise((r) => (answer = r));
    const { result } = await renderHook(() => useActiveOrg(), { wrapper });
    await settle();
    expect(result.current.loading).toBe(true);
    await act(async () => answer([org('o2', 'Ventas')]));
    expect(result.current.active?.id).toBe('o2');
    await relaunch();
    mockOrgs = never;
    const next = await renderHook(() => useActiveOrg(), { wrapper });
    await settle();
    expect(next.result.current.active?.id).toBe('o2');
  });

  it('say why when nothing was kept and the read fails', async () => {
    mockOrgs = async () => {
      throw new Error('sin red');
    };
    const { result } = await renderHook(() => useActiveOrg(), { wrapper });
    await settle();
    expect(result.current.error).not.toBeNull();
  });
});

describe('the profile', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <ProfileProvider>{children}</ProfileProvider>;

  it('opens from the phone before the database answers', async () => {
    writeCache('profile', { userId: 'ana', name: 'Ana' });
    await relaunch();
    const { result } = await renderHook(() => useProfile(), { wrapper });
    await settle();
    expect(result.current.loading).toBe(false);
    expect(result.current.profile).toMatchObject({ name: 'Ana' });
  });

  it('stays the same object when the database says the same', async () => {
    writeCache('profile', { userId: 'ana', name: 'Ana' });
    await relaunch();
    let answer!: (v: Profile | null) => void;
    mockProfile = () => new Promise((r) => (answer = r));
    const { result } = await renderHook(() => useProfile(), { wrapper });
    await settle();
    const shown = result.current;
    await act(async () => answer({ userId: 'ana', name: 'Ana' } as unknown as Profile));
    expect(result.current).toBe(shown);
  });

  it('waits for the database when the person has none yet', async () => {
    let answer!: (v: Profile | null) => void;
    mockProfile = () => new Promise((r) => (answer = r));
    const { result } = await renderHook(() => useProfile(), { wrapper });
    await settle();
    expect(result.current.loading).toBe(true);
    await act(async () => answer(null));
    expect(result.current).toMatchObject({ loading: false, profile: null });
  });
});

describe('the connections', () => {
  it('are loaded at once from the phone, so the AI gate does not wait', async () => {
    writeCache('connections:o1', [{ id: 'c1' }]);
    await relaunch();
    const { result } = await renderHook(() => useConnections('o1'));
    await settle();
    expect(result.current).toMatchObject({ loaded: true, items: [{ id: 'c1' }] });
  });

  it('are loaded once read when nothing was kept, even if the read fails', async () => {
    mockConnections = async () => {
      throw new Error('sin red');
    };
    const { result } = await renderHook(() => useConnections('o1'));
    await settle();
    expect(result.current.loaded).toBe(true);
    expect(result.current.error).not.toBeNull();
  });
});

describe('the screens after the way in', () => {
  it('show the decisions and routines kept on the phone before the database answers', async () => {
    writeCache('inbox:o1', [{ id: 'd1' }]);
    writeCache('routines:o1:a1', [{ id: 'r1' }]);
    await relaunch();
    const inbox = await renderHook(() => useInbox('o1'));
    const routines = await renderHook(() => useRoutines('o1', 'a1'));
    await settle();
    expect(inbox.result.current.decisions).toEqual([{ id: 'd1' }]);
    expect(routines.result.current.items).toEqual([{ id: 'r1' }]);
  });
});
