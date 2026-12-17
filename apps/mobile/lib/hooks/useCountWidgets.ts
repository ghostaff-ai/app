import type { AgentPhoto } from '@ghostaff/shared';
import { useEffect } from 'react';
import { count } from '../usage';

/**
 * Counts an agent's widgets coming on screen (usage-data.md): `shown` while they are, swiped to on a phone or beside
 * the chat on a desktop. Its page with none on it is no widget seen.
 */
export function useCountWidgets(orgId: string | null, agentId: string | undefined, photo: AgentPhoto | null, shown: boolean, place: 'phone' | 'desktop'): void {
  const seen = shown && !!(photo?.blocks.length || photo?.proposal);
  useEffect(() => {
    if (orgId && agentId && seen) count(orgId, 'widgets_viewed', { place });
  }, [orgId, agentId, seen, place]);
}
