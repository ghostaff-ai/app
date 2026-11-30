import { type KeyValueStore, sessionStorageKey, sharedSessionStorage } from '@/lib/auth/sessionStorage';

// The session in the keychain shared with the share extension (share-sheet.md).

function memory(opts: { broken?: boolean } = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  const check = () => {
    if (opts.broken) throw new Error('no keychain');
  };
  return {
    data,
    getItem: async (k) => (check(), data.get(k) ?? null),
    setItem: async (k, v) => void (check(), data.set(k, v)),
    removeItem: async (k) => void (check(), data.delete(k)),
  };
}

const KEY = 'sb-abc-auth-token';

describe('sharedSessionStorage', () => {
  it('moves a session from AsyncStorage to the keychain on its first read, so nobody is signed out', async () => {
    const keychain = memory();
    const legacy = memory();
    legacy.data.set(KEY, '{"access_token":"a"}');
    const store = sharedSessionStorage(keychain, legacy);
    expect(await store.getItem(KEY)).toBe('{"access_token":"a"}');
    expect(keychain.data.get(KEY)).toBe('{"access_token":"a"}');
    expect(legacy.data.has(KEY)).toBe(false);
  });

  it('writes to the keychain and reads it back, leaving nothing behind in AsyncStorage', async () => {
    const keychain = memory();
    const legacy = memory();
    legacy.data.set(KEY, 'old');
    const store = sharedSessionStorage(keychain, legacy);
    await store.setItem(KEY, 'new');
    expect(await store.getItem(KEY)).toBe('new');
    expect(legacy.data.has(KEY)).toBe(false);
    await store.removeItem(KEY);
    expect(await store.getItem(KEY)).toBeNull();
  });

  it('falls back to AsyncStorage when the keychain fails', async () => {
    const legacy = memory();
    const store = sharedSessionStorage(memory({ broken: true }), legacy);
    await store.setItem(KEY, 'v');
    expect(legacy.data.get(KEY)).toBe('v');
    expect(await store.getItem(KEY)).toBe('v');
    await store.removeItem(KEY);
    expect(legacy.data.has(KEY)).toBe(false);
  });

  it('names the session as supabase-js does by default', () => {
    expect(sessionStorageKey('https://abcdefgh.supabase.co')).toBe('sb-abcdefgh-auth-token');
    expect(sessionStorageKey('http://127.0.0.1:54321')).toBe('sb-127-auth-token');
  });
});
