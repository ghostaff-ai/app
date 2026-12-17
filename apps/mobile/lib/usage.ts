import type { UsageAttrs, UsageEvent } from '@ghostaff/shared';
import { trackEvent } from '@ghostaff/shared/services';
import { supabase } from './supabase';

/**
 * Counts what a person did (usage-data.md), from the catalog in @ghostaff/shared. What can't be counted is logged
 * and the screen goes on: usage data never stands between a person and their work.
 */
export function count<E extends UsageEvent>(orgId: string, event: E, attrs: UsageAttrs<E>): void {
  trackEvent(supabase, orgId, event, attrs).catch((e: unknown) => console.warn('[usage] not counted', event, e));
}
