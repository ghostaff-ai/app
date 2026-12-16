import { usageScreenOf } from '@ghostaff/shared';
import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { count } from '../usage';

/**
 * Counts each visit to a screen of the active organisation (usage-data.md): one place, the
 * signed-in layout, rather than a call in every screen.
 */
export function useCountScreens(orgId: string | null): void {
  const pathname = usePathname();
  useEffect(() => {
    const screen = usageScreenOf(pathname);
    if (!orgId || !screen) return;
    count(orgId, 'screen_viewed', { screen });
  }, [orgId, pathname]);
}
