import { describeError, pushSwitchOn, PUSH_KIND_NAMES } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { getAgent } from '@ghostaff/shared/services';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { PushSwitchRow } from '@/components/push/PushPage';
import { ErrorText, ListSection, Loading, Notice } from '@/components/ui';
import { usePushSettings } from '@/lib/hooks/usePushSettings';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// An agent's two pushes for the signed-in person (decision-notifications.md, «Settings»): when it
// answers and when it could not finish. From the agent's Ajustes and from Notificaciones under Tu cuenta;
// the same switches either way.

export default function NotificacionesDelAgente() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { organizations } = useActiveOrg();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [readError, setReadError] = useState<string | null>(null);
  const { settings, error, setSwitch } = usePushSettings();

  useEffect(() => {
    if (!id) return;
    let current = true;
    getAgent(supabase, id)
      .then((a) => {
        if (current) setAgent(a);
      })
      .catch((e: unknown) => {
        if (!current) return;
        setReadError(describeError(e).text);
        setAgent(null);
      });
    return () => {
      current = false;
    };
  }, [id]);

  if (agent === undefined || (agent && !settings && !error)) return <Loading />;
  if (!agent) return <Notice title="No encontramos este agente" body={readError ?? undefined} />;
  if (!settings) return <Notice title="No hemos podido leer tus avisos" body={error ?? undefined} />;
  const org = organizations.find((o) => o.id === agent.orgId);
  const companyOff = settings.paused || !pushSwitchOn(settings, agent.orgId, null, 'all');
  const footer = settings.paused
    ? 'Tienes todos los avisos apagados, en Tu cuenta.'
    : companyOff
      ? `Tienes apagados los avisos de ${org?.name ?? 'este espacio'}: no te llega nada de ${agent.name}.`
      : 'En los chats que sigues: los que has abierto o en los que has escrito.';

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12">
      <Stack.Screen options={{ title: `Notificaciones de ${agent.name}` }} />
      <ListSection footer={footer}>
        <PushSwitchRow
          testID="push-agent-reply"
          title={PUSH_KIND_NAMES.reply}
          on={pushSwitchOn(settings, agent.orgId, agent.id, 'reply')}
          onChange={(on) => void setSwitch({ orgId: agent.orgId, agentId: agent.id, kind: 'reply', on })}
        />
        <PushSwitchRow
          testID="push-agent-failed"
          title={PUSH_KIND_NAMES.failed}
          on={pushSwitchOn(settings, agent.orgId, agent.id, 'failed')}
          onChange={(on) => void setSwitch({ orgId: agent.orgId, agentId: agent.id, kind: 'failed', on })}
        />
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
