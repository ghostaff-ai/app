import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { connection, watchedFetch } from './connection';
import { type KeyValueStore, SESSION_KEYCHAIN_SERVICE, sessionStorageKey, sharedSessionStorage } from './auth/sessionStorage';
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

export const supabase = createClient(url, supabaseAnonKey || 'not-configured', {
  auth: {
    storage: sessionStore(),
    storageKey: sessionStorageKey(url),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // Google in Expo Go comes back with a one-time code to exchange for the session.
    flowType: 'pkce',
  },
  // How each request goes, and the live connection's pulse, say whether the service can be reached (connection.ts).
  global: { fetch: watchedFetch(connection, true) },
  realtime: {
    heartbeatCallback: (status) => {
      if (status === 'ok') connection.reached();
      else if (status === 'timeout' || status === 'error') connection.doubt();
    },
  },
});
