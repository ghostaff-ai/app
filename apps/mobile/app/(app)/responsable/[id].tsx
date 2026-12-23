import { describeError } from '@ghostaff/shared';
import type { Agent, AgentAccess } from '@ghostaff/shared';
import { getAgent, listAgentAccess, listAgents, setAgentReportsTo, setAgentReportsToAgent } from '@ghostaff/shared/services';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { possibleBosses } from '@/lib/team/filters';

// Who one agent answers to (agent-sheet.md): one person of the company, who gets everything it says in its chat,
// or another agent, whose helper it becomes (agents-under-agents.md, decisions 1 and 10): what it needs reaches
// that agent first. Owners only; only someone who may see the agent can be picked, and no agent that would make a
// loop or a job agent (the database checks all of it). A pick shows at once and goes back if the database refuses it.

export default function Responsable() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [people, setPeople] = useState<AgentAccess[]>([]);
  const [team, setTeam] = useState<Agent[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The latest pick: a failed save goes back only if nobody picked again meanwhile.
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [a, access] = await Promise.all([getAgent(supabase, id), listAgentAccess(supabase, id)]);
      setAgent(a);
      setPeople(access);
      if (a) setTeam(await listAgents(supabase, a.orgId));
      setError(null);
    } catch (e) {
      setError(describeError(e).text);
      setAgent((a) => a ?? null);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (agent === undefined) return <Loading />;
  if (!agent) return <Notice title="No hemos podido abrir esto" body={error ?? undefined} />;

  const pick = async (to: { person: string } | { boss: string }) => {
    const before = agent;
    const mine = ++latest.current;
    setAgent('person' in to ? { ...agent, reportsTo: to.person, reportsToAgent: null } : { ...agent, reportsTo: null, reportsToAgent: to.boss });
    setError(null);
    try {
      if ('person' in to) await setAgentReportsTo(supabase, agent.id, to.person);
      else await setAgentReportsToAgent(supabase, agent.id, to.boss);
    } catch (e) {
      if (mine !== latest.current) return;
      setAgent(before);
      setError(`No se ha guardado. ${describeError(e).text}`);
    }
  };

  const seeing = people.filter((p) => p.level !== 'none');
  const hidden = people.filter((p) => p.level === 'none');
  const bosses = possibleBosses(agent, team);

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
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
