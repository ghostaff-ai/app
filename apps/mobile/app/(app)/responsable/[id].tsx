import { describeError } from '@ghostaff/shared';
import type { Agent, AgentAccess } from '@ghostaff/shared';
import { getAgent, listAgentAccess, setAgentReportsTo } from '@ghostaff/shared/services';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { supabase } from '@/lib/supabase';

// Who one agent answers to (agent-sheet.md): exactly one person of the company, who gets everything it
// says in its chat. Owners only; only someone who may see the agent can be picked (the database checks
// both). A pick shows at once and goes back if the database refuses it.

export default function Responsable() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [people, setPeople] = useState<AgentAccess[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The latest pick: a failed save goes back only if nobody picked again meanwhile.
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [a, access] = await Promise.all([getAgent(supabase, id), listAgentAccess(supabase, id)]);
      setAgent(a);
      setPeople(access);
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

  const pick = async (person: AgentAccess) => {
    const before = agent;
    const mine = ++latest.current;
    setAgent({ ...agent, reportsTo: person.userId, reportsToAgent: null });
    setError(null);
    try {
      await setAgentReportsTo(supabase, agent.id, person.userId);
    } catch (e) {
      if (mine !== latest.current) return;
      setAgent(before);
      setError(`No se ha guardado. ${describeError(e).text}`);
    }
  };

  const seeing = people.filter((p) => p.level !== 'none');
  const hidden = people.filter((p) => p.level === 'none');

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16">
      <Stack.Screen options={{ title: 'Responde ante' }} />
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
            onPress={() => void pick(p)}
          />
        ))}
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
