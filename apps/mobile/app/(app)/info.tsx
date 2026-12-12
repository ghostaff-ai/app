import { describeError } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { agentJob, deleteAgent, isMainAgent } from '@ghostaff/shared/services';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { GroupFace } from '@/components/chat/GroupFace';
import { Avatar } from '@/components/chat/Message';
import { Bell, Eye, FolderSimple, Prohibit, UsersThree } from '@/components/icons';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, RowIcon } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { useAgents } from '@/lib/hooks/useAgents';
import { useChatMembers, useMembers, useMyLevels } from '@/lib/hooks/useChat';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { GHOSTS } from '@/lib/team';

// A chat's info, as WhatsApp's group info (Álvaro, 2026-12-12: «entender cómo el
// chat habilita a los agentes»), opened by tapping the chat's header. Who is in it
// and how each takes part: in an agent's chat, the agent answers everything and
// everyone who may see it reads it, writing only with «Hablar»; in General every
// person writes and an agent answers only when @mentioned. Then the chat's files
// and notifications. An owner changes who may see the agent («Quién puede») or
// removes it from the team, which deletes this chat for everyone; nobody removes
// an agent from one chat alone, since an agent's chat is the agent's.
// `/info?agent=<id>&thread=<chat>` for an agent's chat, `/info?thread=<chat>` for General.

export default function ChatInfo() {
  const { agent: agentId, thread } = useLocalSearchParams<{ agent?: string; thread?: string }>();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const { items: agents, loading: agentsLoading } = useAgents(orgId);
  const { levels, loading: levelsLoading, error: levelsError, reload: reloadLevels } = useMyLevels(orgId);
  // Back from «Quién puede», what changed shows.
  const chat = useChatMembers(agentId ?? null);
  const reloadChat = chat.reload;
  useFocusEffect(
    useCallback(() => {
      void reloadLevels();
      void reloadChat();
    }, [reloadLevels, reloadChat]),
  );
  if (!agentId) {
    const known = !agentsLoading && !levelsLoading;
    return <GeneralInfo thread={thread ?? null} agents={known ? agents.filter((a) => levels[a.id] === 'talk') : null} agentsError={levelsError} />;
  }
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) return agentsLoading ? <Loading /> : <Notice title="No encontramos este agente" body="Puede que ya no esté en el equipo, o que no tengas acceso." />;
  return <AgentInfo agent={agent} thread={thread ?? null} members={chat.members} loading={chat.loading} error={chat.error} isOwner={active?.role === 'owner'} />;
}

function AgentInfo({
  agent,
  thread,
  members,
  loading,
  error,
  isOwner,
}: {
  agent: Agent;
  thread: string | null;
  members: ReturnType<typeof useChatMembers>['members'];
  loading: boolean;
  error: string | null;
  isOwner: boolean;
}) {
  const { session } = useAuth();
  const me = session?.user.id;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const writers = members.filter((m) => m.level === 'talk').length;
  const count = members.length === 1 ? '1 persona' : `${members.length} personas`;

  const remove = async () => {
    setBusy(true);
    setRemoveError(null);
    try {
      await deleteAgent(supabase, agent.id);
      // Its chat and desk are gone too: back to Equipo, not to them.
      router.dismissTo('/');
    } catch (e) {
      setRemoveError(describeError(e).text);
      setBusy(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12">
      <Stack.Screen options={{ title: 'Info. del chat' }} />
      <View className="mt-6 items-center">
        <Image source={GHOSTS[agent.ghost].picture} style={{ width: 96, height: 96 }} resizeMode="contain" accessibilityIgnoresInvertColors />
        <Text accessibilityRole="header" className="mt-3 font-display text-title2 text-ink">
          {agent.name}
        </Text>
        <Text className="mt-1 text-center text-base text-muted">{agentJob(agent)}</Text>
        {(loading && !members.length) || error ? null : (
          <Text testID="chat-info-count" className="mt-1 text-footnote text-muted">
            Chat de {count} y {agent.name}
          </Text>
        )}
      </View>

      <ListSection>
        <ListRow leading={<RowIcon icon={UsersThree} />} title="Su mesa" subtitle={`Lo que ${agent.name} guarda y lo que te espera`} chevron onPress={() => router.push(`/agente/${agent.id}`)} />
        {thread ? <ListRow leading={<RowIcon icon={FolderSimple} />} title="Archivos" subtitle="Fotos y documentos de este chat" chevron onPress={() => router.push(`/archivos?thread=${thread}`)} /> : null}
        <ListRow leading={<RowIcon icon={Bell} />} title="Notificaciones" subtitle={`Cuándo te avisa ${agent.name}`} chevron onPress={() => router.push(`/agente/${agent.id}/notificaciones`)} />
      </ListSection>

      <ListSection
        header="En este chat"
        footer={`${agent.name} contesta a todo lo que se escribe aquí. Si mencionas a otro agente con @, también contesta aquí, si puedes hablar con él. Lo lee todo el que puede ver a ${agent.name}${writers < members.length ? '; escribe quien puede hablarle' : ''}.`}
      >
        <ListRow
          testID="chat-info-agent"
          leading={<Image source={GHOSTS[agent.ghost].picture} style={{ width: 32, height: 32 }} resizeMode="contain" />}
          title={agent.name}
          subtitle={isMainAgent(agent) ? 'Agente principal · contesta aquí' : 'Agente · contesta aquí'}
        />
        {members.map((m) => (
          <ListRow
            key={m.userId}
            testID={`chat-info-member-${m.userId}`}
            leading={<Avatar name={m.displayName} id={m.userId} size={32} />}
            title={m.userId === me ? `${m.displayName} (tú)` : m.displayName}
            subtitle={m.role === 'owner' ? 'Propietario · escribe' : m.level === 'talk' ? 'Escribe' : 'Solo lee'}
          />
        ))}
      </ListSection>
      <ErrorText>{error}</ErrorText>

      {isOwner ? (
        <ListSection>
          <ListRow leading={<RowIcon icon={Eye} />} title="Quién puede" subtitle={`Quién ve a ${agent.name} y quién le habla`} chevron onPress={() => router.push(`/acceso/${agent.id}`)} />
          {isMainAgent(agent) ? null : (
            <ListRow
              testID="chat-info-remove"
              leading={<RowIcon icon={Prohibit} tone="danger" />}
              title={confirming ? 'Cancelar' : 'Quitar del equipo'}
              tone={confirming ? 'default' : 'danger'}
              onPress={() => setConfirming((v) => !v)}
            />
          )}
        </ListSection>
      ) : null}
      {isOwner && !isMainAgent(agent) && confirming ? (
        <View className="mt-3">
          <Text className="mb-3 text-center text-footnote text-muted">Se borra también este chat, para todos.</Text>
          <Button label={`Sí, quitar a ${agent.name}`} variant="danger" busy={busy} onPress={() => void remove()} />
        </View>
      ) : null}
      <ErrorText>{removeError}</ErrorText>
    </ScrollView>
  );
}

/** General's info: every person writes, and the agents come in only when @mentioned. */
function GeneralInfo({ thread, agents, agentsError }: { thread: string | null; /** Null while they load. */ agents: Agent[] | null; agentsError: string | null }) {
  const { session } = useAuth();
  const me = session?.user.id;
  const { active } = useActiveOrg();
  const { members, loading, error } = useMembers(active?.id ?? null);
  const mainGhost = useMemo(() => agents?.find(isMainAgent)?.ghost ?? 'base', [agents]);
  const first = members.find((m) => m.userId !== me);
  if (loading && !members.length) return <Loading />;
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12">
      <Stack.Screen options={{ title: 'Info. del chat' }} />
      <View className="mt-6 items-center">
        <View style={{ transform: [{ scale: 2 }] }} className="my-5">
          <GroupFace person={first ? { name: first.displayName, id: first.userId } : null} ghost={mainGhost} />
        </View>
        <Text accessibilityRole="header" className="mt-3 font-display text-title2 text-ink">
          General
        </Text>
        <Text className="mt-1 text-center text-base text-muted">El chat de las personas de {active?.name ?? 'la empresa'}</Text>
      </View>

      {thread ? (
        <ListSection>
          <ListRow leading={<RowIcon icon={FolderSimple} />} title="Archivos" subtitle="Fotos y documentos de este chat" chevron onPress={() => router.push(`/archivos?thread=${thread}`)} />
        </ListSection>
      ) : null}

      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : (
        <ListSection header={members.length === 1 ? '1 persona' : `${members.length} personas`} footer="Todas las personas de la empresa están aquí y escriben.">
          {members.map((m) => (
            <ListRow
              key={m.userId}
              testID={`chat-info-member-${m.userId}`}
              leading={<Avatar name={m.displayName} id={m.userId} size={32} />}
              title={m.userId === me ? `${m.displayName} (tú)` : m.displayName}
              subtitle={m.role === 'owner' ? 'Propietario' : null}
            />
          ))}
        </ListSection>
      )}

      <ListSection
        header="Agentes"
        footer="Aquí los agentes no contestan, salvo al que menciones con @. Cada día leen un resumen de lo que habláis."
      >
        {agents === null ? null : agents.length ? (
          agents.map((a) => (
            <ListRow
              key={a.id}
              testID={`chat-info-agent-${a.id}`}
              leading={<Image source={GHOSTS[a.ghost].picture} style={{ width: 32, height: 32 }} resizeMode="contain" />}
              title={a.name}
              subtitle={`Contesta si escribes @${a.name}`}
            />
          ))
        ) : (
          <ListRow title="Ninguno al que puedas mencionar" />
        )}
      </ListSection>
      <ErrorText>{agentsError}</ErrorText>
    </ScrollView>
  );
}
