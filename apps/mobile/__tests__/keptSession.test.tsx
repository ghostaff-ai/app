// A launch after a while away (app-speed.md, step 6): the token is over an hour old, and supabase-js renews it before
// saying there is a session. The one kept on the device opens the app meanwhile, and offline it is still theirs.
import type { Session } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AuthProvider, useAuth } from '@/lib/auth/AuthContext';
import { noteSignedIn } from '@/lib/auth/asThePerson';
import { sessionStorageKey } from '@/lib/auth/sessionStorage';
import { connection } from '@/lib/connection';
import { storedSession, supabase } from '@/lib/supabase';

jest.mock('@/lib/env', () => ({ supabaseUrl: 'http://ghostaff.test', supabaseAnonKey: 'public-key', shareGroup: null, googleClientIds: {} }));

const KEY = sessionStorageKey('http://ghostaff.test');
const session = (token: string, expiresIn: number) =>
  ({ access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.round(Date.now() / 1000) + expiresIn, user: { id: 'ana' } }) as Session;

function Who() {
  const { session: s, loading } = useAuth();
  return <Text>{loading ? 'esperando' : (s?.access_token ?? 'nadie')}</Text>;
}
const open = async () => {
  await render(
    <AuthProvider>
      <Who />
    </AuthProvider>,
  );
  await act(async () => {});
};

type Answer = Awaited<ReturnType<typeof supabase.auth.getSession>>;
let answer: (a: Answer) => void;
let tell: (event: string, s: Session | null) => void;
beforeEach(async () => {
  await AsyncStorage.clear();
  jest.spyOn(supabase.auth, 'getSession').mockImplementation(() => new Promise((r) => (answer = r)));
  jest.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation(((f: typeof tell) => {
    tell = f;
    return { data: { subscription: { unsubscribe: () => {} } } };
  }) as never);
});
afterEach(() => {
  jest.restoreAllMocks();
  noteSignedIn(false);
});

describe('the session kept on the device', () => {
  it('is read once for all who ask at the same time', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify(session('kept', 3600)));
    const reads = jest.spyOn(AsyncStorage, 'getItem');
    reads.mockClear();
    const all = await Promise.all(Array.from({ length: 10 }, () => storedSession()));
    expect(all.map((s) => s?.access_token)).toEqual(Array(10).fill('kept'));
    expect(reads.mock.calls).toEqual([[KEY]]);
  });

  it('lets the person in before the server renews it, and takes the new one when it comes', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify(session('old', -7200)));
    await open();
    expect(screen.getByText('old')).toBeTruthy();
    await act(async () => tell('TOKEN_REFRESHED', session('new', 3600)));
    expect(screen.getByText('new')).toBeTruthy();
  });

  it('draws nothing again when the browser announces the same one, and does for a renewed token', async () => {
    const same = session('kept', 3600);
    await AsyncStorage.setItem(KEY, JSON.stringify(same));
    const drawn = jest.fn();
    const Reader = () => {
      drawn(useAuth().session?.access_token);
      return null;
    };
    await render(
      <AuthProvider>
        <Reader />
      </AuthProvider>,
    );
    await act(async () => {});
    drawn.mockClear();
    await act(async () => tell('SIGNED_IN', JSON.parse(JSON.stringify(same)) as Session));
    expect(drawn).not.toHaveBeenCalled();
    await act(async () => tell('TOKEN_REFRESHED', { ...same, access_token: 'new' }));
    expect(drawn).toHaveBeenLastCalledWith('new');
  });

  it('is still theirs when there is no network to renew it', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify(session('old', -7200)));
    await open();
    await act(async () => {
      tell('INITIAL_SESSION', null);
      answer({ data: { session: null }, error: new Error('Failed to fetch') } as unknown as Answer);
    });
    expect(screen.getByText('old')).toBeTruthy();
    // And nothing is asked as nobody meanwhile.
    const send = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]'));
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null }, error: new Error('Failed to fetch') });
    expect((await supabase.from('memberships').select('*').retry(false)).error).not.toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('lets nobody stay once the server refuses to renew it', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify(session('old', -7200)));
    await open();
    await AsyncStorage.removeItem(KEY); // supabase-js forgets it
    await act(async () => {
      tell('SIGNED_OUT', null);
      answer({ data: { session: null }, error: new Error('refresh_token_not_found') } as unknown as Answer);
    });
    expect(screen.getByText('nadie')).toBeTruthy();
  });

  it('waits to know when there is none', async () => {
    await open();
    expect(screen.getByText('esperando')).toBeTruthy();
    await act(async () => answer({ data: { session: null }, error: null }));
    expect(screen.getByText('nadie')).toBeTruthy();
  });

  it('is none when what is kept is no session', async () => {
    for (const kept of ['{', 'null', '{"access_token":"a"}']) {
      await AsyncStorage.setItem(KEY, kept);
      expect(await storedSession()).toBeNull();
    }
  });
});

describe('someone in, whose token can’t be renewed', () => {
  it('never asks the database as nobody, which would answer as if they had nothing', async () => {
    const send = jest.fn(async (..._: unknown[]) => new Response('[]', { status: 200 }));
    jest.spyOn(globalThis, 'fetch').mockImplementation(send as unknown as typeof fetch);
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null }, error: new Error('Failed to fetch') });
    const doubt = jest.spyOn(connection, 'doubt');
    noteSignedIn(true);
    const refused = await supabase.from('memberships').select('*').retry(false);
    expect(refused.data).toBeNull();
    expect(refused.error?.message).toMatch(/Network request failed/);
    expect(send).not.toHaveBeenCalled();
    // Never sent, so it doesn't say the service can't be reached.
    expect(doubt).not.toHaveBeenCalled();

    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: session('new', 3600) }, error: null });
    expect((await supabase.from('memberships').select('*')).data).toEqual([]);
  });
});
