import { describeError } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { getAgent } from '@ghostaff/shared/services';
import { Redirect, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { AgentPage } from '@/components/agent/AgentPage';
import { Loading, Notice } from '@/components/ui';
import { useMyLevels } from '@/lib/hooks/useChat';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// One agent's desk on a phone, «Metas y datos» in its sheet (agente/[id]/ajustes.tsx;
// agent-sheet.md): components/agent/AgentPage.tsx. On a desktop the desk stands beside the chat, so
// this address opens the chat (chat/[agent].tsx).

export default function Agente() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const { levels, reload: reloadLevels } = useMyLevels(orgId);
  useFocusEffect(
    useCallback(() => {
      void reloadLevels();
    }, [reloadLevels]),
  );
  useEffect(() => {
    if (!id || desktop) return;
    getAgent(supabase, id)
      .then(setAgent)
      .catch((e: unknown) => {
        setError(describeError(e).text);
        setAgent(null);
      });
  }, [id, desktop]);

  if (desktop && id) return <Redirect href={`/chat/${id}`} />;
  if (agent === undefined) return <Loading />;
  if (!agent) return <Notice title="No encontramos este agente" body={error ?? undefined} />;

  return (
    <View className="flex-1 bg-surface">
      <Stack.Screen options={{ title: `Metas y datos de ${agent.name}` }} />
      <AgentPage agent={agent} level={levels[agent.id]} />
    </View>
  );
}
