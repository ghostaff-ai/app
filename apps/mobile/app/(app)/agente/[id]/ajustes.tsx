import { describeError, followsAgent } from '@ghostaff/shared';
import type { Agent, AgentAccess, OrgMember, Routine } from '@ghostaff/shared';
import { deleteAgent, getAgent, listAgentAccess, listMembers, listRoutines, setAgentFillsSpare } from '@ghostaff/shared/services';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { Bell, Brain, Clock, Eye, Lightning, LinkSimple, Prohibit, User } from '@/components/icons';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, RowIcon } from '@/components/ui';
import { useMyLevels } from '@/lib/hooks/useChat';
import { RUNS, seenLine, toolsLine, whenLine } from '@/lib/agentSheet';
import { useAuth } from '@/lib/auth/AuthContext';
import { usePushSettings } from '@/lib/hooks/usePushSettings';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// An agent's sheet, behind the gear on top of its page (agent-sheet.md, Álvaro 2026-12-12): everything
// about how it is set, each line with its value so it reads without opening anything. Who it answers
// to (one person, who gets everything it says), when it works (its own timetable and its scheduled
// tasks), who may see it, what it works with, and how it runs. An owner opens each line to change it;
// the main agent can propose the same changes (rule 6). Then what is the person's own (its memory,
// whether it tells them what it says: on by default only when it answers to them, switched right here),
// extra runs and removing it (two taps, so not by accident).

export default function AjustesDelAgente() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  // Null until read: a line whose facts are unknown says so, never a value that may be false.
  const [members, setMembers] = useState<OrgMember[] | null>(null);
  const [access, setAccess] = useState<AgentAccess[] | 'failed' | null>(null);
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { levels, reload: reloadLevels } = useMyLevels(orgId);
  const { session } = useAuth();
  const push = usePushSettings();
  const owner = active?.role === 'owner' && !!agent && active.id === agent.orgId;
  // A late answer about another agent is dropped.
  const current = useRef(id);
  current.current = id;

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const a = await getAgent(supabase, id);
      if (current.current !== id) return;
      setAgent(a);
      if (!a) return;
      const [people, tasks] = await Promise.all([listMembers(supabase, a.orgId), listRoutines(supabase, a.orgId, a.id)]);
      if (current.current !== id) return;
      setMembers(people);
      setRoutines(tasks);
      setError(null);
    } catch (e) {
      if (current.current !== id) return;
      setError(describeError(e).text);
      setAgent((x) => x ?? null);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void reloadLevels();
      void load();
    }, [reloadLevels, load]),
  );
  // Who may see it is the owners' to read (list_agent_access refuses anyone else).
  useEffect(() => {
    if (!owner || !agent) return;
    const agentId = agent.id;
    listAgentAccess(supabase, agentId)
      .then((list) => current.current === agentId && setAccess(list))
      .catch(() => current.current === agentId && setAccess('failed'));
  }, [owner, agent]);

  if (agent === undefined) return <Loading />;
  if (!agent) return <Notice title="No encontramos este agente" body={error ?? undefined} />;
  const level = levels[agent.id];
  const reportsTo = agent.reportsTo && members ? (members.find((m) => m.userId === agent.reportsTo)?.displayName ?? null) : null;
  const unknown = 'No se ha podido leer';
  const canTalk = level === 'talk' && agent.runner !== 'ordago_job';
  const onRunner = agent.runner === 'ghostaff' || agent.isMain;
  const hears = push.settings ? followsAgent(push.settings, agent, session?.user.id ?? null) : false;

  const toggleFills = async (on: boolean) => {
    setError(null);
    setAgent({ ...agent, fillsSpare: on });
    try {
      await setAgentFillsSpare(supabase, agent.id, on);
    } catch (e) {
      setAgent({ ...agent, fillsSpare: !on });
      setError(describeError(e).text);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAgent(supabase, agent.id);
      // Its page and chat are gone too: back to Equipo, not to them.
      router.dismissTo('/');
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12">
      <Stack.Screen options={{ title: `Ficha de ${agent.name}` }} />
      <ListSection footer={reportsTo ? `A ${reportsTo} le llega todo lo que ${agent.name} dice en su chat, aunque no lo abra.` : undefined}>
        <ListRow
          testID="agent-reports-to"
          leading={<RowIcon icon={User} />}
          title="Responde ante"
          subtitle={members === null ? (error ? unknown : null) : (reportsTo ?? 'Nadie todavía')}
          chevron={owner}
          onPress={owner ? () => router.push(`/responsable/${agent.id}`) : undefined}
        />
        <ListRow
          testID="agent-routines"
          leading={<RowIcon icon={Clock} />}
          title="Cuándo trabaja"
          subtitle={routines === null ? (error ? unknown : null) : whenLine(agent, routines)}
          chevron={canTalk}
          onPress={canTalk ? () => router.push(`/tareas-programadas/${agent.id}`) : undefined}
        />
        {owner ? (
          <ListRow
            testID="agent-access"
            leading={<RowIcon icon={Eye} />}
            title="Quién lo ve"
            subtitle={access === 'failed' ? unknown : access ? seenLine(access) : null}
            chevron
            onPress={() => router.push(`/acceso/${agent.id}`)}
          />
        ) : level ? (
          <ListRow leading={<RowIcon icon={Eye} />} title="Tú" subtitle={level === 'talk' ? `Puedes hablar con ${agent.name}` : level === 'read' ? `Puedes ver a ${agent.name}` : `No ves a ${agent.name}`} />
        ) : null}
        <ListRow
          testID="agent-tools"
          leading={<RowIcon icon={LinkSimple} />}
          title="Herramientas"
          subtitle={toolsLine(agent)}
          chevron={owner}
          onPress={owner ? () => router.push(`/herramientas/${agent.id}`) : undefined}
        />
        <ListRow leading={<RowIcon icon={Lightning} />} title="Cómo trabaja" subtitle={agent.isMain ? `${RUNS.chat}; para lo que pide más, en su propio ordenador` : RUNS[agent.runner]} />
      </ListSection>

      <ListSection>
        {agent.runner === 'chat' ? (
          // What it keeps for itself, for whoever may see it (agent-context.md PR 2, decision 7).
          <ListRow
            testID="agent-memory"
            leading={<RowIcon icon={Brain} />}
            title="Memoria"
            subtitle={`Lo que ${agent.name} recuerda para hacer su trabajo`}
            chevron
            onPress={() => router.push(`/agente/${agent.id}/memoria`)}
          />
        ) : null}
        {/* The person's own pushes from this agent (decision-notifications.md, «Settings»), for whoever sees it:
            the switch says whether it tells them what it says; the row opens the finer switches. */}
        <ListRow
          testID="agent-notifications"
          leading={<RowIcon icon={Bell} />}
          title="Avisarme"
          subtitle={
            push.settings === null
              ? push.error
                ? unknown
                : null
              : hears
                ? `De todo lo que ${agent.name} dice en su chat`
                : `Solo de lo que ${agent.name} te contesta a ti`
          }
          onPress={() => router.push(`/agente/${agent.id}/notificaciones`)}
          accessibilityHint="Abre qué avisos te llegan de este agente"
          controls={
            push.settings ? (
              <Switch
                testID="agent-follow"
                accessibilityLabel={`Avisarme de todo lo que dice ${agent.name}`}
                value={hears}
                onValueChange={(on) => void push.setFollow(agent, on)}
              />
            ) : null
          }
        />
      </ListSection>

      {owner && (onRunner || !agent.isMain) ? (
        <ListSection>
          {onRunner ? (
            <ListRow
              title="Aprovechar el crédito que sobra"
              subtitle="Turnos extra cuando la suscripción va por debajo de lo que toca esta semana"
              trailing={
                <Switch
                  testID="agent-fills-spare"
                  accessibilityLabel={`${agent.name} aprovecha el crédito que sobra`}
                  value={agent.fillsSpare}
                  onValueChange={(on) => void toggleFills(on)}
                />
              }
            />
          ) : null}
          {agent.isMain ? null : (
            <ListRow
              leading={<RowIcon icon={Prohibit} tone="danger" />}
              title={confirming ? 'Cancelar' : 'Quitar del equipo'}
              tone={confirming ? 'default' : 'danger'}
              onPress={() => setConfirming((v) => !v)}
            />
          )}
        </ListSection>
      ) : null}
      {owner && !agent.isMain && confirming ? (
        <View className="mt-3">
          <Button label={`Sí, quitar a ${agent.name}`} variant="danger" busy={busy} onPress={() => void remove()} />
        </View>
      ) : null}
      {!owner ? <Text className="mt-6 px-1 text-center text-footnote text-muted">Lo cambia quien es propietario de la empresa, o Dirección con su permiso.</Text> : null}
      <ErrorText>{error ?? (push.settings ? push.error : null)}</ErrorText>
    </ScrollView>
  );
}
