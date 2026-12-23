import { describeError } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { getAgent, listAgents, setAgentReportsToAgent } from '@ghostaff/shared/services';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { possibleBosses } from '@/lib/team/filters';

// Who an agent has under it (agents-under-agents.md, decision 10): an owner puts another agent at its charge, which
// is the same as that agent's «Responde ante» choosing this one. Only agents that wouldn't make a loop are offered
// (the database checks it too). Taking one away is choosing another for it in its own «Responde ante».

export default function ASuCargo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  // Null until read, or when it couldn't be: never «nobody can be put here» when it is only unknown.
  const [team, setTeam] = useState<Agent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The helpers whose save is under way: a second tap on one waits for the first, and each failure rolls back its own.
  const saving = useRef(new Set<string>());

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const a = await getAgent(supabase, id);
      setAgent(a);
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

  if (agent === undefined || (agent && team === null && !error)) return <Loading />;
  if (!agent || !team) return <Notice title="No hemos podido abrir esto" body={error ?? undefined} />;

  const candidates = team.filter((c) => c.id !== agent.id && possibleBosses(c, team).some((b) => b.id === agent.id));

  const put = async (helper: Agent) => {
    if (helper.reportsToAgent === agent.id || saving.current.has(helper.id)) return;
    saving.current.add(helper.id);
    const was = { reportsTo: helper.reportsTo, reportsToAgent: helper.reportsToAgent };
    const set = (change: Pick<Agent, 'reportsTo' | 'reportsToAgent'>) =>
      setTeam((t) => t && t.map((a) => (a.id === helper.id ? { ...a, ...change } : a)));
    set({ reportsTo: null, reportsToAgent: agent.id });
    setError(null);
    try {
      await setAgentReportsToAgent(supabase, helper.id, agent.id);
    } catch (e) {
      set(was);
      setError(`No se ha guardado ${helper.name}. ${describeError(e).text}`);
    } finally {
      saving.current.delete(helper.id);
    }
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16">
      <Stack.Screen options={{ title: 'A su cargo' }} />
      <ListSection
        footer={
          candidates.length
            ? `Lo que necesite le llegará primero a ${agent.name}, y dejará de salir en Equipo. Para quitarlo, elige otro en su «Responde ante».`
            : `No hay ningún agente que pueda quedar a cargo de ${agent.name}.`
        }
      >
        {candidates.map((c) => (
          <ListRow
            key={c.id}
            testID={`put-under-${c.id}`}
            title={c.name}
            multiple
            checked={c.reportsToAgent === agent.id}
            onPress={() => void put(c)}
          />
        ))}
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
