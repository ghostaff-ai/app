import type { SpaceInterview } from '@ghostaff/shared';
import { getInterview } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase';

/**
 * Dirección's interview of the space (direccion-goes-after-you.md): where it stands, for the chat's
 * header. `loaded` tells «never had one» (null) from «not read yet». Pass null to read nothing.
 */
export function useInterview(orgId: string | null) {
  const [interview, setInterview] = useState<SpaceInterview | null>(null);
  const [loaded, setLoaded] = useState(false);
  // The space being shown: an answer for one you already left is dropped.
  const current = useRef(orgId);
  current.current = orgId;

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      const got = await getInterview(supabase, orgId);
      if (current.current !== orgId) return;
      setInterview(got);
      setLoaded(true);
    } catch {
      // The header keeps its usual line; the next message reads it again.
    }
  }, [orgId]);

  useEffect(() => {
    setInterview(null);
    setLoaded(false);
    void reload();
  }, [reload]);

  return { interview, loaded, reload };
}
