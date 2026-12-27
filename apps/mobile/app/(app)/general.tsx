import { router, Stack, useFocusEffect } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { decideAction, dictateNote, isMainAgent, undoSettingChange } from '@ghostaff/shared/services';
import { GroupFace } from '@/components/chat/GroupFace';
import { Wallpaper } from '@/components/chat/Wallpaper';
import { WallpaperNote } from '@/components/chat/WallpaperNote';
import { ChatDock } from '@/components/chat/ChatDock';
import { ChatList, type RenderMessage } from '@/components/chat/ChatList';
import { Composer } from '@/components/chat/Composer';
import { cardControls, MessageView } from '@/components/chat/Message';
import { ShortAnswer } from '@/components/chat/ShortAnswer';
import { FolderSimple, Icon, MagnifyingGlass } from '@/components/icons';
import { ChatShapes } from '@/components/Skeleton';
import { Notice } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { ChatSearch } from '@/components/chat/ChatSearch';
import { agentIdsNamed, groupSubtitle, typingLine } from '@/lib/chat';
import { useAccountAsks } from '@/lib/hooks/useAccountAsks';
import { useAgents } from '@/lib/hooks/useAgents';
import { useEngine } from '@/lib/hooks/useConnections';
import { useGeneralChat, useMembers, useMyLevels, useTyping, writingReply } from '@/lib/hooks/useChat';
import { useDeadEnd } from '@/lib/hooks/useErrorLog';
import { useActionError } from '@/lib/hooks/useActionError';
import { useGoToMessage } from '@/lib/hooks/useGoToMessage';
import { useGuideCards } from '@/lib/hooks/useGuideCards';
import { ChatError } from '@/components/chat/ChatError';
import { teamAtWork } from '@/components/chat/working/steps';
import { useMessageActions } from '@/lib/hooks/useMessageActions';
import { draftKey } from '@/lib/drafts';
import { KeyboardColumn } from '@/lib/keyboard';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePush } from '@/lib/push/PushProvider';
import { usePalette } from '@/lib/theme';
import { lookOf } from '@/lib/team';
import { generalChat } from '@/lib/wallpaperStore';

// General (docs/plans/ongoing/general-chat.md): the people's chat, one per
// organisation, where everyone in it talks to each other, mostly by voice
// notes, as in a WhatsApp group. The mic is the main button; with only
// «@Secretaría» in the box the note goes to her. Agents stay out unless a
// message @mentions one the writer may talk to; then it answers in its own
// chat, and here goes a line or two of it (ShortAnswer). Transcripts are folded: the audio is the message.

export default function General() {
  const { session } = useAuth();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const me = session?.user.id;
  const c = usePalette();
  const headerHeight = useHeaderHeight();
  const engine = useEngine();
  const { items: agents, reload: reloadAgents } = useAgents(orgId);
  const { members } = useMembers(orgId);
  const { levels } = useMyLevels(orgId);
  const { chatId, messages, openedAt, readByAll, reactions, actions, pinned, pinnedOlder, sendFiles, stop, loadOlder, reach, loading, missing, error, send, sendVoice, retryTranscript } = useGeneralChat(orgId);
  const [actionError, setActionError] = useActionError();
  const { searching, setSearching, startAt, onStarted, pick, jumpRef, jumpTo } = useGoToMessage(reach, undefined, setActionError);
  // How tall the composer and what floats with it is, for the messages to end above it.
  const [dock, setDock] = useState(0);
  const myName = members.find((m) => m.userId === me)?.displayName ?? '';
  const typing = useTyping(chatId, me ? { userId: me, name: myName } : null);
  const typingNow = typingLine(typing.others);
  // An agent at work here says what it is doing, as in its own chat (agent-working-look.md, decision 4).
  const atWork = useMemo(() => teamAtWork(messages), [messages]);

  // While General is on screen, its pushes aren't shown.
  const { setOnScreen } = usePush();
  useFocusEffect(
    useCallback(() => {
      setOnScreen('/general');
      return () => setOnScreen(null);
    }, [setOnScreen]),
  );

  // @ offers the agents the person may talk to, and the other people.
  const talkable = useMemo(() => agents.filter((a) => levels[a.id] === 'talk'), [agents, levels]);
  const names = useMemo(
    () => [...talkable.map((a) => a.name), ...members.filter((m) => m.userId !== me).map((m) => m.displayName)],
    [talkable, members, me],
  );
  // Every agent's name is drawn bold in the messages, also one the viewer can't call.
  const shown = useMemo(() => [...agents.map((a) => a.name), ...members.map((m) => m.displayName)], [agents, members]);
  const ghostOf = useMemo(() => Object.fromEntries(agents.map((a) => [a.id, lookOf(a)])), [agents]);
  const others = useMemo(() => members.filter((m) => m.userId !== me), [members, me]);
  const people = useMemo(() => groupSubtitle(others.map((m) => m.displayName), talkable.length), [others, talkable]);
  const main = useMemo(() => lookOf(agents.find(isMainAgent) ?? { ghost: 'base' }), [agents]);
  const isOwner = active?.role === 'owner';
  const owners = useMemo(() => members.filter((m) => m.role === 'owner').map((m) => m.displayName), [members]);
  const asks = useAccountAsks({ orgId, messages, agents, reloadAgents, owners, isOwner, returnPath: 'general' });
  const guides = useGuideCards({ messages, isOwner, owners, canTalk: true });
  const decide = useMemo(
    () => async (actionId: string, decision: 'approve' | 'reject') => {
      if (!engine) throw new Error('not signed in');
      await decideAction(engine, actionId, decision);
    },
    [engine],
  );
  const undo = useMemo(
    () => async (actionId: string) => {
      if (!engine) throw new Error('not signed in');
      return undoSettingChange(engine, actionId);
    },
    [engine],
  );

  const ma = useMessageActions({
    messages,
    reactions,
    actions,
    me,
    canWrite: true,
    pinned,
    pinnedOlder,
    agents: talkable,
    send,
    sendVoice: engine ? (note, tagged, quoted) => sendVoice(note, agentIdsNamed(talkable, tagged), quoted) : undefined,
    dictate: engine ? (org, note) => dictateNote(engine, org, note.audio, note.mimeType) : undefined,
    jumpTo,
    onError: setActionError,
    sendFiles: engine ? sendFiles : undefined,
  });

  const { itemProps } = ma;
  const writingId = writingReply(messages)?.id;
  const renderMessage = useCallback<RenderMessage>(
    (row, ticks) =>
      row.message.shortOf ? (
        <ShortAnswer
          message={row.message}
          look={row.message.authorAgentId ? ghostOf[row.message.authorAgentId] : undefined}
          canOpen={!!row.message.authorAgentId && (levels[row.message.authorAgentId] ?? 'none') !== 'none'}
        />
      ) : (
        <MessageView
          message={row.message}
          mine={row.message.authorKind === 'person' && row.message.authorUserId === me}
          look={row.message.authorAgentId ? ghostOf[row.message.authorAgentId] : undefined}
          showAuthor={row.first}
          ticks={ticks}
          unplayed={row.unread}
          names={shown}
          canDecide={isOwner}
          onDecide={decide}
          onUndo={undo}
          {...cardControls(row.message, { asks, guides })}
          onRetryTranscript={retryTranscript}
          me={me}
          transcript="none"
          onStop={row.message.id === writingId ? stop : undefined}
          {...itemProps(row.message)}
        />
      ),
    [ghostOf, levels, me, shown, isOwner, decide, undo, asks, guides, retryTranscript, writingId, stop, itemProps],
  );

  useDeadEnd(!loading && missing && 'general not found');

  if (loading)
    return (
      <View className="flex-1 bg-surface">
        <Wallpaper chat={orgId ? generalChat(orgId) : undefined} />
        <ChatShapes composer />
      </View>
    );
  if (missing) return <Notice title="No encontramos el chat General" body="Vuelve a Equipo y ábrelo de nuevo." />;

  return (
    <View className="flex-1 bg-surface">
      <Wallpaper chat={orgId ? generalChat(orgId) : undefined} />
      <Stack.Screen
        options={{
          title: 'General',
          headerRight: () => (
            <View className="flex-row">
              <Pressable accessibilityRole="button" accessibilityLabel="Buscar en el chat" onPress={() => setSearching(true)} hitSlop={6} className="min-h-11 min-w-11 items-center justify-center active:opacity-60">
                <Icon icon={MagnifyingGlass} size={22} color={c.ink} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Archivos del chat"
                onPress={() => router.push(`/archivos?thread=${chatId}`)}
                hitSlop={6}
                className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
              >
                <Icon icon={FolderSimple} size={22} color={c.ink} />
              </Pressable>
            </View>
          ),
          headerTitle: () => (
            <Pressable
              testID="general-header"
              accessibilityRole="button"
              accessibilityLabel="General"
              accessibilityHint="Abre la información del chat: quién está y cómo participa"
              onPress={() => router.push(chatId ? `/info?thread=${chatId}` : '/info')}
              hitSlop={8}
              className="flex-row items-center active:opacity-60"
              style={{ maxWidth: 260 }}
            >
              <GroupFace person={others[0] ? { name: others[0].displayName, id: others[0].userId } : null} ghost={main.ghost} appearance={main.appearance} />
              <View className="ml-2 flex-shrink">
                <Text className="font-display text-base text-ink" numberOfLines={1}>
                  General
                </Text>
                <Text className={`text-caption ${typingNow || atWork ? 'text-chat-accent' : 'text-muted'}`} numberOfLines={1} accessibilityLiveRegion="polite">
                  {typingNow ?? atWork ?? people}
                </Text>
              </View>
            </Pressable>
          ),
        }}
      />
      {ma.pinnedBar}
      <KeyboardColumn offset={headerHeight} padsSafeArea>
        {/* The keyboard's room is padding on the column, which a floating child's `bottom` doesn't see: the dock goes by this one, which shrinks. */}
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1, paddingBottom: !searching && messages.length > 0 ? 0 : dock }}>
            {searching ? (
              <ChatSearch threadId={chatId} messages={messages} onClose={() => setSearching(false)} onPick={pick} />
            ) : messages.length === 0 ? (
              <View className="flex-1 items-center justify-center px-6">
                <WallpaperNote>
                  <Text className="text-center font-display text-title2 text-ink">Habla con tu equipo</Text>
                  <Text className="mt-2 text-center text-base text-muted">
                    Mándale un audio a quien está en {active?.name ?? 'la empresa'}. Si mencionas a un agente con @, aquí deja una respuesta corta y el resto está en su chat. Cada día leen lo que habláis.
                  </Text>
                </WallpaperNote>
              </View>
            ) : (
              <ChatList
                bottomInset={dock}
                messages={messages}
                me={me}
                openedAt={openedAt}
                readByAll={readByAll}
                jumpRef={jumpRef}
                startAt={startAt}
                onStarted={onStarted}
                onReachStart={loadOlder}
                renderMessage={renderMessage}
              />
            )}
          </View>
          <ChatDock onHeight={setDock}>
            <ChatError texts={[error, actionError]} />
            <Composer
              placeholder="Mensaje"
              names={names}
              onSend={ma.send}
              onVoiceNote={ma.sendVoice}
              above={ma.above}
              prefill={ma.prefill}
              focusKey={ma.focusKey}
              maxLength={ma.maxLength}
              onAttach={ma.attach ? (k) => void ma.attach!(k) : undefined}
              attached={ma.attached}
              onTyping={typing.say}
              draftKey={me && orgId ? draftKey(me, orgId, 'general') : null}
              onPassword={asks.offerPassword}
            />
          </ChatDock>
        </View>
      </KeyboardColumn>
      {ma.overlays}
    </View>
  );
}
