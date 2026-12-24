import { listShareTargets, type ShareTarget } from '@ghostaff/shared/services';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useAiConsent } from '../aiConsent';
import { useAuth } from '../auth/AuthContext';
import { SESSION_KEYCHAIN_SERVICE, sessionStorageKey } from '../auth/sessionStorage';
import { engineUrl, shareGroup, supabaseAnonKey, supabaseUrl } from '../env';
import { useActiveOrg } from '../org/ActiveOrgContext';
import { supabase } from '../supabase';
import { writeShareDefaults } from './extensionDefaults';

// What the share extension needs to send as the person (docs/plans/ongoing/
// share-sheet.md), told through the App Group's defaults whenever the app is
// open signed in: where Supabase and the engine are, where the session is
// kept, and the spaces to share to, each with its Dirección. Cleared on
// sign-out, so the extension asks to sign in, and until the person agrees to the AI getting their data.
// Only the iPhone has that extension: elsewhere nothing is asked or told.

/** The defaults key the extension reads; the payload's shape is `ShareConfig` in targets/share. */
export const SHARE_DEFAULTS_KEY = 'share';

export interface ShareConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  engineUrl: string;
  sessionKey: string;
  keychainService: string;
  targets: ShareTarget[];
}

export function shareConfig(targets: ShareTarget[]): ShareConfig {
  return {
    supabaseUrl,
    supabaseAnonKey,
    engineUrl,
    sessionKey: sessionStorageKey(supabaseUrl),
    // expo-secure-store files an item without biometrics under `<service>:no-auth`.
    keychainService: `${SESSION_KEYCHAIN_SERVICE}:no-auth`,
    targets,
  };
}

export function ShareTargetsSync(): null {
  const { session } = useAuth();
  const { organizations } = useActiveOrg();
  const userId = session?.user.id ?? null;
  const { agreed, known } = useAiConsent(userId);
  // The list is a new array at every launch and reload, mostly with the same spaces: only a change in them asks again.
  const spaces = JSON.stringify(organizations.map((o) => [o.id, o.name, o.kind]));

  useEffect(() => {
    if (Platform.OS !== 'ios' || !shareGroup || !supabaseUrl || !engineUrl) return;
    // What is shared goes to an agent without opening the app: not once we know they haven't said yes (public-release.md).
    if (!userId || (known && !agreed)) {
      writeShareDefaults(shareGroup, SHARE_DEFAULTS_KEY, undefined);
      return;
    }
    if (!agreed) return;
    let current = true;
    listShareTargets(supabase, userId)
      .then((targets) => {
        if (current) writeShareDefaults(shareGroup, SHARE_DEFAULTS_KEY, JSON.stringify(shareConfig(targets)));
      })
      // The last list stays; the next time the app opens tries again.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [userId, spaces, agreed, known]);

  return null;
}
