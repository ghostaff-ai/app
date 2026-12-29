import { describeError } from '@ghostaff/shared';
import { adjustAgent } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from '../supabase';

/** «Ajustar con …» (agent-builder.md, slice 4): opens the conversation with the main agent where this agent is adjusted. */
export function useAdjustAgent(agentId: string | null) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = useCallback(async () => {
    if (!agentId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { id } = await adjustAgent(supabase, agentId);
      router.push(`/nuevo-agente?draft=${id}`);
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(false);
    }
  }, [agentId, busy]);
  return { open, busy, error };
}
