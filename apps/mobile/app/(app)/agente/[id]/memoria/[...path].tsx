import { memoryPath } from '@ghostaff/shared';
import { getAgent } from '@ghostaff/shared/services';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { MemoryNoteView } from '@/components/memory/MemoryNoteView';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// One file of an agent's own memory (agent-context.md PR 2): what the agent's reply links to when it
// says what it kept, and what «Memoria de Finanzas» opens. The owners of the agent's organisation
// correct and forget it here (agent-memory.md decision 5).

export default function RecuerdoDelAgente() {
  const { id, path: raw } = useLocalSearchParams<{ id: string; path: string | string[] }>();
  const path = memoryPath(Array.isArray(raw) ? raw.join('/') : (raw ?? ''));
  const { organizations } = useActiveOrg();
  const [orgId, setOrgId] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let current = true;
    getAgent(supabase, id)
      .then((a) => current && setOrgId(a?.orgId ?? null))
      .catch(() => current && setOrgId(null));
    return () => {
      current = false;
    };
  }, [id]);
  return (
    <MemoryNoteView
      source={id ? { agentId: id } : null}
      path={path}
      back={{ label: 'Ver su memoria', onPress: () => router.replace(`/agente/${id}/memoria`) }}
      canEdit={organizations.some((o) => o.id === orgId && o.role === 'owner')}
    />
  );
}
