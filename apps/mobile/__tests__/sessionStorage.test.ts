import { type KeyValueStore, sessionStorageKey, sharedSessionStorage, sharingReads } from '@/lib/auth/sessionStorage';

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

/** A store whose reads end when the test says, each with what was kept when it began; its writes too, if held. */
function slow(opts: { holdWrites?: boolean } = {}) {
  let kept: string | null = 'old';
  const reads: { end: () => void; fail: () => void }[] = [];
  const writes: (() => void)[] = [];
  const write = (value: string | null) =>
    new Promise<void>((resolve) => {
      const end = () => {
        kept = value;
        resolve();
      };
      if (opts.holdWrites) writes.push(end);
      else end();
    });
  const store: KeyValueStore = {
    getItem: () => {
      const value = kept;
      return new Promise((resolve, reject) => reads.push({ end: () => resolve(value), fail: () => reject(new Error('no store')) }));
    },
    setItem: (_key, value) => write(value),
    removeItem: () => write(null),
  };
  return { store: sharingReads(store), reads, writes };
}

describe('sharingReads', () => {
  it('reads once for all who ask while that read is on its way', async () => {
    const { store, reads } = slow();
    const asked = Array.from({ length: 10 }, () => store.getItem(KEY));
    expect(reads).toHaveLength(1);
    reads[0]!.end();
    expect(await Promise.all(asked)).toEqual(Array(10).fill('old'));
  });

  it('keeps nothing once the read is over: the share extension may have renewed the session', async () => {
    const { store, reads } = slow();
    const first = store.getItem(KEY);
    reads[0]!.end();
    await first;
    void store.getItem(KEY);
    expect(reads).toHaveLength(2);
  });

  it('shares only the reads of the same key', () => {
    const { store, reads } = slow();
    void store.getItem(KEY);
    void store.getItem(`${KEY}-code-verifier`);
    expect(reads).toHaveLength(2);
  });

  it.each([
    ['a write', (store: KeyValueStore) => store.setItem(KEY, 'new'), 'new'],
    ['a removal', (store: KeyValueStore) => store.removeItem(KEY), null],
  ])('reads again after %s, even with an earlier read still on its way', async (_name, change, now) => {
    const { store, reads } = slow();
    const before = store.getItem(KEY);
    await change(store);
    const after = store.getItem(KEY);
    expect(reads).toHaveLength(2);
    // The earlier one ending doesn't take the newer one's place away.
    reads[0]!.end();
    expect(await before).toBe('old');
    const joined = store.getItem(KEY);
    expect(reads).toHaveLength(2);
    reads[1]!.end();
    expect(await Promise.all([after, joined])).toEqual([now, now]);
  });

  it.each([
    ['a write', (store: KeyValueStore) => store.setItem(KEY, 'new'), 'new'],
    ['a removal', (store: KeyValueStore) => store.removeItem(KEY), null],
  ])('joins no read from before or during %s, once it ends', async (_name, change, now) => {
    const { store, reads, writes } = slow({ holdWrites: true });
    void store.getItem(KEY);
    const changing = change(store);
    void store.getItem(KEY);
    expect(reads).toHaveLength(2);
    writes[0]!();
    await changing;
    const after = store.getItem(KEY);
    expect(reads).toHaveLength(3);
    reads[2]!.end();
    expect(await after).toBe(now);
  });

  it('forgets a read that failed, and one begun during a write that failed', async () => {
    const { store, reads } = slow();
    const failing = store.getItem(KEY);
    reads[0]!.fail();
    await expect(failing).rejects.toThrow('no store');
    const again = store.getItem(KEY);
    reads[1]!.end();
    expect(await again).toBe('old');

    let failWrite = () => {};
    let count = 0;
    const broken = sharingReads({
      getItem: () => (count++, new Promise(() => {})),
      setItem: () => new Promise((_, reject) => (failWrite = () => reject(new Error('full')))),
      removeItem: async () => {},
    });
    const writing = broken.setItem(KEY, 'new');
    void broken.getItem(KEY);
    failWrite();
    await expect(writing).rejects.toThrow('full');
    void broken.getItem(KEY);
    expect(count).toBe(2);
  });
});
