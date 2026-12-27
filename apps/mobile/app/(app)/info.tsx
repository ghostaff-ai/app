import type { Agent } from '@ghostaff/shared';
import { isMainAgent } from '@ghostaff/shared/services';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { GroupFace } from '@/components/chat/GroupFace';
import { Avatar } from '@/components/chat/Avatar';
import { DownloadSimple, FolderSimple, PaintBrush } from '@/components/icons';
import { ErrorText, ListRow, ListSection, Loading, RowIcon } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { useAgents } from '@/lib/hooks/useAgents';
import { useMembers, useMyLevels } from '@/lib/hooks/useChat';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { lookOf } from '@/lib/team';
import { AgentFace } from '@/components/ghost/AgentFace';
import { wallpaperName } from '@/lib/wallpapers';
import { generalChat, useWallpaper } from '@/lib/wallpaperStore';

// General's info, as WhatsApp's group info (Álvaro, 2026-12-12: «entender cómo el chat habilita a
// los agentes»), opened by tapping its header: every person writes, and an agent answers only when
// @mentioned. Then its files. An agent's chat opens the agent's sheet instead (agente/[id]/ajustes.tsx).
// `/info?thread=<chat>`.

export default function ChatInfo() {
  const { thread } = useLocalSearchParams<{ thread?: string }>();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const { items: agents, loading: agentsLoading } = useAgents(orgId);
  const { levels, loading: levelsLoading, error: levelsError, reload: reloadLevels } = useMyLevels(orgId);
  useFocusEffect(
    useCallback(() => {
      void reloadLevels();
    }, [reloadLevels]),
  );
  const known = !agentsLoading && !levelsLoading;
  return <GeneralInfo thread={thread ?? null} agents={known ? agents.filter((a) => levels[a.id] === 'talk') : null} agentsError={levelsError} />;
}

/** General's info: every person writes, and the agents come in only when @mentioned. */
function GeneralInfo({ thread, agents, agentsError }: { thread: string | null; /** Null while they load. */ agents: Agent[] | null; agentsError: string | null }) {
  const { session } = useAuth();
  const me = session?.user.id;
  const { active } = useActiveOrg();
  const { members, loading, error } = useMembers(active?.id ?? null);
  const main = useMemo(() => lookOf(agents?.find(isMainAgent) ?? { ghost: 'base' }), [agents]);
  const { wallpaper, own } = useWallpaper(generalChat(active?.id ?? ''));
  const first = members.find((m) => m.userId !== me);
  if (loading && !members.length) return <Loading />;
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12">
      <Stack.Screen options={{ title: 'Info. del chat' }} />
      <View className="mt-6 items-center">
        <View style={{ transform: [{ scale: 2 }] }} className="my-5">
          <GroupFace person={first ? { name: first.displayName, id: first.userId } : null} ghost={main.ghost} appearance={main.appearance} />
        </View>
        <Text accessibilityRole="header" className="mt-3 font-display text-title2 text-ink">
          General
        </Text>
        <Text className="mt-1 text-center text-base text-muted">El chat de las personas de {active?.name ?? 'la empresa'}</Text>
      </View>

      <ListSection>
        {thread ? <ListRow leading={<RowIcon icon={FolderSimple} />} title="Archivos" subtitle="Fotos y documentos de este chat" chevron href={`/archivos?thread=${thread}`} /> : null}
        <ListRow testID="chat-wallpaper-row" leading={<RowIcon icon={PaintBrush} />} title="Fondo de este chat" subtitle={own ? wallpaperName(wallpaper) : 'El de todos los chats'} chevron href="/fondo?chat=general" />
        {/* An export is made and read on a computer (chat-import.md). */}
        {thread && Platform.OS === 'web' && active?.role === 'owner' ? (
          <ListRow leading={<RowIcon icon={DownloadSimple} />} title="Importar conversación" subtitle="Trae lo que hablasteis en Telegram" chevron href="/importar-chat" />
        ) : null}
      </ListSection>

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
              leading={<AgentFace ghost={a.ghost} appearance={a.appearance} size={32} />}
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
