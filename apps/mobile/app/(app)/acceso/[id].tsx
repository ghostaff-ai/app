import { describeError } from '@ghostaff/shared';
import type { AgentAccess, AgentLevel } from '@ghostaff/shared';
import { listAgentAccess, setAgentAccess } from '@ghostaff/shared/services';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { RowShapes } from '@/components/Skeleton';
import { ErrorText, LEVEL_NAMES, LevelPicker, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { useAgent } from '@/lib/hooks/useAgents';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// Who may use one agent (team-chat.md, decisions 6 and 7): each member of the
// organisation with Nada · Ver · Hablar. Owners only; an owner always talks.
// A change shows at once and is undone if the database refuses it.

export default function Acceso() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const { agent, error: unread } = useAgent(id, active?.id ?? null);
  const [people, setPeople] = useState<AgentAccess[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  if (!agent || (!people && error)) return <Notice title="Solo quien es propietario de la empresa puede ver esto" body={error ?? unread ?? undefined} />;

  const change = async (person: AgentAccess, level: AgentLevel) => {
    const before = people;
    setPeople((ps) => ps && ps.map((p) => (p.userId === person.userId ? { ...p, level, isDefault: false } : p)));
        setError(null);
    try {
      await setAgentAccess(supabase, agent.id, person.userId, level);
    } catch (e) {
      setPeople(before);
      setError(`No se ha guardado lo de ${person.displayName}. ${describeError(e).text}`);
    }
  };

  const others = people?.filter((p) => p.role !== 'owner');

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16">
      <Stack.Screen options={{ title: 'Quién lo ve' }} />
      <ListSection
        footer={
          others?.length === 0
            ? 'Aún no hay nadie más en la empresa. Cuando invites a alguien, eliges aquí qué puede hacer.'
            : 'Con «Ver» lee sus conversaciones y lo que ha hecho. Con «Hablar» además le pide trabajo. Con «Nada» no lo ve.'
        }
      >
        {(people ?? []).map((p) => (
          <ListRow
            key={p.userId}
            title={p.displayName}
            subtitle={p.role === 'owner' ? 'Propietario, siempre habla' : p.isDefault ? `Lo de siempre: ${LEVEL_NAMES[agent.memberDefault]}` : null}
            trailing={p.role === 'owner' ? undefined : <LevelPicker label={`${p.displayName}, ${agent.name}`} value={p.level} onChange={(l) => void change(p, l)} />}
          />
        ))}
        {people ? null : <RowShapes />}
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
