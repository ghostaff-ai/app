import { describeError } from '@ghostaff/shared';
import type { AgentAccess } from '@ghostaff/shared';
import { listAgentAccess, setAgentReportsTo, setAgentReportsToAgent } from '@ghostaff/shared/services';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { RowShapes } from '@/components/Skeleton';
import { ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { useAgent } from '@/lib/hooks/useAgents';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { possibleBosses } from '@/lib/team/filters';

// Who one agent answers to (agent-sheet.md): one person of the company, who gets everything it says in its chat,
// or another agent, whose helper it becomes (agents-under-agents.md, decisions 1 and 10): what it needs reaches
// that agent first. Owners only; only someone who may see the agent can be picked, and no agent that would make a
// loop or a job agent (the database checks all of it). A pick shows at once and goes back if the database refuses it.

export default function Responsable() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const { agent, team, error: unread, change } = useAgent(id, active?.id ?? null);
  const [people, setPeople] = useState<AgentAccess[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The latest pick: a failed save is told only if nobody picked again meanwhile.
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setPeople(await listAgentAccess(supabase, id));
      setError(null);
    } catch (e) {
      setError(describeError(e).text);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Its people are the owners' to read: anyone else waits for the refusal, rather than see the page go.
  if (agent === undefined || (active?.role !== 'owner' && !people && !error)) return <Loading />;
  if (!agent || (!people && error)) return <Notice title="No hemos podido abrir esto" body={error ?? unread ?? undefined} />;

  const pick = async (to: { person: string } | { boss: string }) => {
    const mine = ++latest.current;
    setError(null);
    try {
      if ('person' in to) await change(agent.id, { reportsTo: to.person, reportsToAgent: null }, () => setAgentReportsTo(supabase, agent.id, to.person));
      else await change(agent.id, { reportsTo: null, reportsToAgent: to.boss }, () => setAgentReportsToAgent(supabase, agent.id, to.boss));
    } catch (e) {
      if (mine !== latest.current) return;
      setError(`No se ha guardado. ${describeError(e).text}`);
    }
  };

  const seeing = (people ?? []).filter((p) => p.level !== 'none');
  const hidden = (people ?? []).filter((p) => p.level === 'none');
  const bosses = possibleBosses(agent, team ?? []);

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16">
      <Stack.Screen options={{ title: 'Responde ante' }} />
      <View accessibilityRole="radiogroup" accessibilityLabel="Responde ante">
        <ListSection
          footer={`Le llega todo lo que ${agent.name} dice en su chat: lo que cuenta, lo que pregunta y lo que falla, aunque no lo abra. Los demás lo siguen leyendo y contestando.${
            hidden.length ? ` Para elegir a ${hidden.map((p) => p.displayName).join(', ')}, primero dale acceso en «Quién lo ve».` : ''
          }`}
        >
          {seeing.map((p) => (
            <ListRow
              key={p.userId}
              testID={`reports-to-${p.userId}`}
              title={p.displayName}
              subtitle={p.role === 'owner' ? 'Propietario' : null}
              checked={agent.reportsTo === p.userId}
              onPress={() => void pick({ person: p.userId })}
            />
          ))}
          {people ? null : <RowShapes />}
        </ListSection>
        {bosses.length ? (
          <ListSection
            header="O bajo otro agente"
            footer={`Lo que ${agent.name} necesite le llega primero a ese agente, que lo resuelve o se lo pasa a su persona. No sale en Equipo: está en la ficha de su agente, en «A su cargo». Las decisiones siguen llegando a una persona.`}
          >
            {bosses.map((b) => (
              <ListRow key={b.id} testID={`reports-to-agent-${b.id}`} title={b.name} checked={agent.reportsToAgent === b.id} onPress={() => void pick({ boss: b.id })} />
            ))}
          </ListSection>
        ) : null}
      </View>
      <ErrorText>{error ?? unread}</ErrorText>
    </ScrollView>
  );
}
