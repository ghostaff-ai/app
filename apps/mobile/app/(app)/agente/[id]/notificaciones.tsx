import { avisoOn, describeError, followsAgent, pushSwitchOn, PUSH_KIND_NAMES } from '@ghostaff/shared';
import type { Agent, AgentAviso } from '@ghostaff/shared';
import { deleteAgentAviso, getAgent, listAgentAvisos } from '@ghostaff/shared/services';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { PushSwitchRow } from '@/components/push/PushPage';
import { ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { silencedFor } from '@/lib/chat';
import { usePushSettings } from '@/lib/hooks/usePushSettings';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// An agent's pushes for the signed-in person (decision-notifications.md, «Settings»): whether what it
// says in its chat reaches them at all (on by default only when it answers to them, agent-sheet.md), then
// when it answers and when it could not finish, then each of its avisos (agent-pings.md: named notifications a
// person asked it for), which its creator or an owner may delete. From the agent's sheet and from Notificaciones
// under Tu cuenta; the same switches either way.

export default function NotificacionesDelAgente() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { organizations } = useActiveOrg();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [readError, setReadError] = useState<string | null>(null);
  const { settings, error, setSwitch, setFollow, setAviso } = usePushSettings();
  const { session } = useAuth();
  const [avisos, setAvisos] = useState<AgentAviso[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [avisoError, setAvisoError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let current = true;
    listAgentAvisos(supabase, { agentId: id })
      .then((list) => {
        if (current) setAvisos(list);
      })
      .catch((e: unknown) => {
        if (current) setAvisoError(describeError(e).text);
      });
    return () => {
      current = false;
    };
  }, [id]);

  const remove = async (aviso: AgentAviso) => {
    setDeleting(true);
    setAvisoError(null);
    try {
      await deleteAgentAviso(supabase, aviso.id);
      setAvisos((list) => list.filter((v) => v.id !== aviso.id));
      setConfirming(null);
    } catch (e) {
      setAvisoError(describeError(e).text);
    } finally {
      setDeleting(false);
    }
  };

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
  const me = session?.user.id ?? null;
  const deletable = avisos.filter((v) => org?.role === 'owner' || (me !== null && v.createdBy === me));
  const companyOff = settings.paused || !pushSwitchOn(settings, agent.orgId, null, 'all');
  const hears = followsAgent(settings, agent, session?.user.id ?? null);
  // Silenced from Equipo, by holding its card.
  const silenced = settings.chatMutes.find((m) => m.orgId === agent.orgId && m.agentId === agent.id);
  const footer = settings.paused
    ? 'Tienes todos los avisos apagados, en Tu cuenta.'
    : companyOff
      ? `Tienes apagados los avisos de ${org?.name ?? 'este espacio'}: no te llega nada de ${agent.name}.`
      : silenced
        ? `Has silenciado este chat ${silencedFor(silenced.until)}: no te llega nada de ${agent.name}. Mantén pulsada su tarjeta en Equipo para quitarlo.`
        : hears
          ? `Te llega lo que ${agent.name} dice en su chat.`
          : `Solo te llega lo que ${agent.name} te contesta a ti, o si te nombra.`;

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12">
      <Stack.Screen options={{ title: `Notificaciones de ${agent.name}` }} />
      <ListSection footer={footer}>
        <PushSwitchRow
          testID="push-agent-follow"
          title="Avisarme de todo lo que dice"
          on={hears}
          onChange={(on) => void setFollow(agent, on)}
        />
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
      <ListSection
        header="Avisos"
        footer={
          avisos.length === 0
            ? `Pídele a ${agent.name} en su chat que te avise de algo («avísame cuando…») y aparecerá aquí.`
            : `Te llegan al momento con su nombre, cuando ${agent.name} los lanza.`
        }
      >
        {avisos.map((v) => (
          <PushSwitchRow key={v.id} testID={`push-aviso-${v.key}`} title={v.label} on={avisoOn(settings, v.id)} onChange={(on) => void setAviso(v.id, on)} />
        ))}
      </ListSection>
      {deletable.length > 0 ? (
        <ListSection footer="Al borrarlo, no le llega a nadie más.">
          {deletable.flatMap((v) =>
            confirming === v.id
              ? [
                  <ListRow key={`${v.id}-yes`} testID={`aviso-delete-confirm-${v.key}`} title={`Sí, borrar «${v.label}»`} tone="danger" onPress={deleting ? undefined : () => void remove(v)} />,
                  <ListRow key={`${v.id}-no`} title="Cancelar" onPress={() => setConfirming(null)} />,
                ]
              : [<ListRow key={v.id} testID={`aviso-delete-${v.key}`} title={`Borrar «${v.label}»`} tone="danger" onPress={() => setConfirming(v.id)} />],
          )}
        </ListSection>
      ) : null}
      <ErrorText>{avisoError}</ErrorText>
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
