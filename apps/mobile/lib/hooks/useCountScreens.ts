import { usageScreenOf } from '@ghostaff/shared';
import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { count } from '../usage';
import { noteWhere } from '../waits';

/**
 * Counts each visit to a screen of the active organisation (usage-data.md): one place, the
 * signed-in layout, rather than a call in every screen.
 */
export function useCountScreens(orgId: string | null): void {
  const pathname = usePathname();
  const screen = usageScreenOf(pathname);
  // While drawing, so the screen below knows where it is before its own effects run (waits.ts).
  noteWhere(orgId, screen);
  useEffect(() => {
    if (!orgId || !screen) return;
    count(orgId, 'screen_viewed', { screen });
  }, [orgId, screen, pathname]);
}
