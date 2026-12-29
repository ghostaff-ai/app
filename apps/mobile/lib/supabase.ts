import './urlPolyfill';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session } from '@supabase/supabase-js';
import type { Database } from '@ghostaff/shared/services';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { connection, watchedFetch } from './connection';
import { asThePerson } from './auth/asThePerson';
import { type KeyValueStore, SESSION_KEYCHAIN_SERVICE, sessionStorageKey, sharedSessionStorage, sharingReads } from './auth/sessionStorage';
import { shareGroup, supabaseAnonKey, supabaseUrl } from './env';

// The app's one Supabase client, signed in as the person using it. Screens and
// components may import it, but only to hand it to @ghostaff/shared/services,
// which is where every query, call and upload is written; sign-in and the
// session go through lib/auth/AuthContext.tsx, the only file that calls
// `supabase.auth`. __tests__/appBoundary.test.ts enforces both (AGENTS.md rules 1 and 3).

export const isConfigured = Boolean(supabaseUrl && supabaseAnonKey);

const url = supabaseUrl || 'http://localhost';

/** On an iPhone build with the App Group, the keychain the share extension reads (share-sheet.md). */
function sessionStore(): KeyValueStore {
  if (Platform.OS !== 'ios' || !shareGroup || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return AsyncStorage;
  const options: SecureStore.SecureStoreOptions = {
    keychainService: SESSION_KEYCHAIN_SERVICE,
    accessGroup: shareGroup,
    // The extension and a background refresh read it while the phone is locked after the first unlock.
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  };
  const keychain: KeyValueStore = {
    getItem: (key) => SecureStore.getItemAsync(key, options),
    setItem: (key, value) => SecureStore.setItemAsync(key, value, options),
    removeItem: (key) => SecureStore.deleteItemAsync(key, options),
  };
  return sharedSessionStorage(keychain, AsyncStorage);
}

const store = sharingReads(sessionStore());
const storageKey = sessionStorageKey(url);

/**
 * The session as it was last kept on the device, without asking anyone whether it still holds: supabase-js's own read
 * waits for the server first when the token is over an hour old. Null when there is none, or it can't be read.
 */
export async function storedSession(): Promise<Session | null> {
  try {
    const kept = JSON.parse((await store.getItem(storageKey)) ?? 'null') as Partial<Session> | null;
    return kept?.access_token && kept.refresh_token && kept.user?.id ? (kept as Session) : null;
  } catch {
    return null;
  }
}

const anonKey = supabaseAnonKey || 'not-configured';

// Typed by the schema: a column a screen or a service names and no migration has fails the typecheck (packages/shared/src/db.ts).
export const supabase = createClient<Database>(url, anonKey, {
  auth: {
    storage: store,
    storageKey,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // Google in Expo Go comes back with a one-time code to exchange for the session.
    flowType: 'pkce',
  },
  // How each request goes, and the live connection's pulse, say whether the service can be reached (connection.ts).
  // One held back for having no token of theirs (asThePerson.ts) was never sent, so it says nothing of that.
  global: { fetch: asThePerson(watchedFetch(connection, true), anonKey) },
  realtime: {
    heartbeatCallback: (status) => {
      if (status === 'ok') connection.reached();
      else if (status === 'timeout' || status === 'error') connection.doubt();
    },
  },
});
