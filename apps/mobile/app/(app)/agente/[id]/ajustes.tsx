import { describeError } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { deleteAgent, getAgent, setAgentFillsSpare } from '@ghostaff/shared/services';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { Bell, Brain, Clock, Eye, Lightning, LinkSimple, Prohibit } from '@/components/icons';
import { Button, ErrorText, LEVEL_NAMES, ListRow, ListSection, Loading, Notice, RowIcon } from '@/components/ui';
import { useMyLevels } from '@/lib/hooks/useChat';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// An agent's settings, behind the gear on top of its page (Jaime, 2026-11-27:
// what is set once shouldn't sit under what it does every day). «Tareas programadas» for
// whoever may talk to it and its «Memoria» for whoever may see it. Its chat is
// the one everyone with access shares (group-chat-per-agent.md): who reads and
// who writes there is «Quién puede». An owner sets that and which connected
// accounts it uses, and can remove it (two taps, so not by accident). On an
// agent with its own runner, an owner also chooses whether it takes extra runs
// while the subscription has weekly use to spare (the engine's spareCredit.ts).
// Anyone who sees it chooses its «Notificaciones», their own.

export default function AjustesDelAgente() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { levels, reload: reloadLevels } = useMyLevels(orgId);
  useFocusEffect(
    useCallback(() => {
      void reloadLevels();
    }, [reloadLevels]),
  );
  useEffect(() => {
    if (!id) return;
    getAgent(supabase, id)
      .then(setAgent)
      .catch((e: unknown) => {
        setError(describeError(e).text);
        setAgent(null);
      });
  }, [id]);

  if (agent === undefined) return <Loading />;
  if (!agent) return <Notice title="No encontramos este agente" body={error ?? undefined} />;
  const owner = active?.role === 'owner' && active.id === agent.orgId;
  const level = levels[agent.id];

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
      <Stack.Screen options={{ title: `Ajustes de ${agent.name}` }} />
      {level === 'talk' && agent.runner !== 'ordago_job' ? (
        <ListSection>
          <ListRow
            testID="agent-routines"
            leading={<RowIcon icon={Clock} />}
            title="Tareas programadas"
            subtitle={`Lo que ${agent.name} hace solo, a su hora`}
            chevron
            onPress={() => router.push(`/tareas-programadas/${agent.id}`)}
          />
        </ListSection>
      ) : null}
      {agent.runner === 'chat' ? (
        <ListSection>
          {/* What it keeps for itself, for whoever may see it (agent-context.md PR 2, decision 7). */}
          <ListRow
            testID="agent-memory"
            leading={<RowIcon icon={Brain} />}
            title="Memoria"
            subtitle={`Lo que ${agent.name} recuerda para hacer su trabajo`}
            chevron
            onPress={() => router.push(`/agente/${agent.id}/memoria`)}
          />
        </ListSection>
      ) : null}
      <ListSection>
        {/* The person's own pushes from this agent (decision-notifications.md, «Settings»), for whoever sees it. */}
        <ListRow
          testID="agent-notifications"
          leading={<RowIcon icon={Bell} />}
          title="Notificaciones"
          subtitle={`Cuándo te avisa ${agent.name}`}
          chevron
          onPress={() => router.push(`/agente/${agent.id}/notificaciones`)}
        />
      </ListSection>
      {level && level !== 'talk' ? <Text className="mt-6 text-center text-footnote text-muted">Puedes {LEVEL_NAMES[level].toLowerCase()} a {agent.name}.</Text> : null}

      {owner ? (
        <ListSection>
          <ListRow
            leading={<RowIcon icon={Eye} />}
            title="Quién puede"
            subtitle={`Ver o hablar con ${agent.name}, persona a persona`}
            chevron
            onPress={() => router.push(`/acceso/${agent.id}`)}
          />
          <ListRow
            leading={<RowIcon icon={LinkSimple} />}
            title="Herramientas"
            subtitle={agent.runner === 'ghostaff' || agent.isMain ? `Qué cuentas y claves usa ${agent.name}` : `Qué cuentas conectadas usa ${agent.name}`}
            chevron
            onPress={() => router.push(`/herramientas/${agent.id}`)}
          />
          {agent.runner === 'ghostaff' || agent.isMain ? (
            <ListRow
              leading={<RowIcon icon={Lightning} />}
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
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
