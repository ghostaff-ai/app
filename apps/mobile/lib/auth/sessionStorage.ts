// Where the app keeps its Supabase session (docs/plans/ongoing/share-sheet.md).
// On the iPhone, in the keychain shared with the share extension through the
// App Group, so the extension sends as the person; it refreshes the session
// there too, and supabase-js reads it from storage every time. Elsewhere, and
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
