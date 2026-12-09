import { usageScreenOf } from '@ghostaff/shared';
import { trackScreen } from '@ghostaff/shared/services';
import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { supabase } from '../supabase';

/**
 * Counts each visit to a screen of the active organisation (usage-data.md): one place, the
 * signed-in layout, rather than a call in every screen. A visit that can't be counted is logged
 * and the screen goes on: usage data never stands between a person and their work.
 */
export function useCountScreens(orgId: string | null): void {
  const pathname = usePathname();
  useEffect(() => {
    const screen = usageScreenOf(pathname);
    if (!orgId || !screen) return;
    trackScreen(supabase, orgId, screen).catch((e: unknown) => console.warn('[usage] visit not counted', screen, e));
  }, [orgId, pathname]);
}
