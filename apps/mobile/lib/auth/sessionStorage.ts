// Where the app keeps its Supabase session (docs/plans/ongoing/share-sheet.md).
// On the iPhone, in the keychain shared with the share extension through the
// App Group, so the extension sends as the person; it refreshes the session
// there too, and supabase-js reads it from storage before every request
// (sharingReads makes one read of those that overlap). Elsewhere, and
// whenever the keychain fails (a build without the App Group, Expo Go), in
// AsyncStorage, as before. The first read after the update moves the session
// over, so nobody is signed out by it.

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** The key supabase-js uses by default, made explicit because the share extension reads it too. */
export function sessionStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
}

/** The keychain service the session is filed under; the extension reads `<service>:no-auth` (expo-secure-store's suffix). */
export const SESSION_KEYCHAIN_SERVICE = 'ghostaff.session';

/** The keychain first, AsyncStorage as the old home and the fallback. */
export function sharedSessionStorage(keychain: KeyValueStore, legacy: KeyValueStore): KeyValueStore {
  return {
    async getItem(key) {
      let kept: string | null;
      try {
        kept = await keychain.getItem(key);
      } catch {
        return legacy.getItem(key);
      }
      if (kept !== null) return kept;
      const old = await legacy.getItem(key);
      if (old === null) return null;
      try {
        await keychain.setItem(key, old);
        await legacy.removeItem(key);
      } catch {
        // It stays where it was and is read from there.
      }
      return old;
    },
    async setItem(key, value) {
      try {
        await keychain.setItem(key, value);
      } catch {
        // A stale copy in the keychain would win the next read.
        await keychain.removeItem(key).catch(() => {});
        return legacy.setItem(key, value);
      }
      await legacy.removeItem(key).catch(() => {});
    },
    async removeItem(key) {
      await Promise.all([keychain.removeItem(key).catch(() => {}), legacy.removeItem(key)]);
    },
  };
}

/**
 * One read for everyone who asks while it is on its way: supabase-js reads the session before every request, and a
 * launch makes dozens at once on a store that takes them one by one. Nothing is kept once it ends, as the share
 * extension renews the session in the keychain. A write lets go of the read on its way when it starts and again when
 * it ends: it may take several steps, and a read begun meanwhile can still hold the old value.
 */
export function sharingReads(store: KeyValueStore): KeyValueStore {
  const reading = new Map<string, Promise<string | null>>();
  const changing = async (key: string, change: () => Promise<void>) => {
    reading.delete(key);
    try {
      await change();
    } finally {
      reading.delete(key);
    }
  };
  return {
    getItem(key) {
      const onItsWay = reading.get(key);
      if (onItsWay) return onItsWay;
      const read = store.getItem(key).finally(() => {
        if (reading.get(key) === read) reading.delete(key);
      });
      reading.set(key, read);
      return read;
    },
    setItem: (key, value) => changing(key, () => store.setItem(key, value)),
    removeItem: (key) => changing(key, () => store.removeItem(key)),
  };
}
