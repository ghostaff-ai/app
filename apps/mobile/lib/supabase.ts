import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { supabaseAnonKey, supabaseUrl } from './env';

// The app's one Supabase client, signed in as the person using it. Screens and
// components may import it, but only to hand it to @ghostaff/shared/services,
// which is where every query, call and upload is written; sign-in and the
// session go through lib/auth/AuthContext.tsx, the only file that calls
// `supabase.auth`. __tests__/appBoundary.test.ts enforces both (AGENTS.md rules 1 and 3).

export const isConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(supabaseUrl || 'http://localhost', supabaseAnonKey || 'not-configured', {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // Google in Expo Go comes back with a one-time code to exchange for the session.
    flowType: 'pkce',
  },
});
