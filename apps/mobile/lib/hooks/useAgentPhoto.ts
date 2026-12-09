import type { AgentPhoto } from '@ghostaff/shared';
import { getAgentPhoto } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from '@/lib/supabase';

// An agent's photo (agent-photo.md), read again each time the screen comes
// into view: the goal strip in its chat (sede-and-trays.md, decision 2). An
// extra on top of the chat, so a failed read shows nothing rather than an error.

export function useAgentPhoto(agentId: string | null): AgentPhoto | null {
  const [photo, setPhoto] = useState<AgentPhoto | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!agentId) return;
      let current = true;
      void getAgentPhoto(supabase, agentId)
        .catch(() => null)
        .then((p) => {
          if (current) setPhoto(p);
        });
      return () => {
        current = false;
      };
    }, [agentId]),
  );
  return photo;
}
