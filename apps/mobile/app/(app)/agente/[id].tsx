import { describeError } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { getAgent } from '@ghostaff/shared/services';
import { Redirect, router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { AgentPage } from '@/components/agent/AgentPage';
import { AgentSwitch } from '@/components/agent/AgentSwitch';
import { GearSix, Icon } from '@/components/icons';
import { Loading, Notice } from '@/components/ui';
import { useMyLevels } from '@/lib/hooks/useChat';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/theme';

// One agent's desk on a phone (sede-and-trays.md, decision 2): «Su mesa | Chat»
// on top, then components/agent/AgentPage.tsx. Its settings are behind the gear
// (agente/[id]/ajustes.tsx). On a desktop the desk stands beside the chat, so
// this address opens the chat (chat/[agent].tsx).

export default function Agente() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const { levels, reload: reloadLevels } = useMyLevels(orgId);
  const c = usePalette();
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
  const level = levels[agent.id];

  return (
    <View className="flex-1 bg-surface">
      <Stack.Screen
        options={{
          title: agent.name,
          headerRight: () => (
            <Pressable
              testID="agent-settings"
              accessibilityRole="button"
              accessibilityLabel={`Ajustes de ${agent.name}`}
              onPress={() => router.push(`/agente/${agent.id}/ajustes`)}
              hitSlop={6}
              className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
            >
              <Icon icon={GearSix} size={22} color={c.ink} />
            </Pressable>
          ),
        }}
      />
      <AgentPage agent={agent} level={level} header={level && level !== 'none' ? <AgentSwitch agentId={agent.id} at="desk" /> : null} />
    </View>
  );
}
