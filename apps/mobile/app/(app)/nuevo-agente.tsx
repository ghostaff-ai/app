import { type Agent, AGENT_EXAMPLES, canStartDraft, describeError, isActionPart } from '@ghostaff/shared';
import { agentHello, agentJob, createAgentDraft, decideAction, isMainAgent, startAgentDraft, tryAgentDraft } from '@ghostaff/shared/services';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { ChatError } from '@/components/chat/ChatError';
import { ChatList, type RenderMessage } from '@/components/chat/ChatList';
import { Composer } from '@/components/chat/Composer';
import { cardControls, MessageView } from '@/components/chat/Message';
import { Wallpaper } from '@/components/chat/Wallpaper';
import { AgentFace } from '@/components/ghost/AgentFace';
import { CaretRight, Icon } from '@/components/icons';
import { DraftCard } from '@/components/team/DraftCard';
import { Button, Chip, ErrorText, Loading, Notice } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { draftKey } from '@/lib/drafts';
import { enqueueNote } from '@/lib/sendQueue';
import { useAccountAsks } from '@/lib/hooks/useAccountAsks';
import { useAgentDraft } from '@/lib/hooks/useAgentDraft';
import { useAgents } from '@/lib/hooks/useAgents';
import { letAgentAnswer, useDraftChat, useMembers, writingReply } from '@/lib/hooks/useChat';
import { useEngine } from '@/lib/hooks/useConnections';
import { useActionError } from '@/lib/hooks/useActionError';
import { useGoToMessage } from '@/lib/hooks/useGoToMessage';
import { useGuideCards } from '@/lib/hooks/useGuideCards';
import { useMessageActions } from '@/lib/hooks/useMessageActions';
import type { RecordedNote } from '@/lib/hooks/useVoiceNote';
import { KeyboardColumn } from '@/lib/keyboard';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePush } from '@/lib/push/PushProvider';
import { supabase } from '@/lib/supabase';
import { lookOf } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// «Nuevo agente» (agent-builder.md, slice 2): an owner creates an agent by telling the main agent
// what they want, in their own words. First «¿Qué quieres que haga?»: the box with its mic, and the
// examples that start it. Then the agent's card on top, filling in as the main agent writes the
// draft, and the conversation with it below, which only the organisation's owners see; on a desktop
// side by side. «Probar» runs it once without touching anything; «Que empiece» makes the agent and opens its chat, where it introduces itself.
// Leaving keeps the draft: Equipo shows it as «Agente a medio crear».
// Once the agent works, the same conversation adjusts it (slice 4, «Ajustar con …» on its sheet): the agent on top,
// which opens its sheet, and every change a card the owner approves.

/** The first message when the owner starts with a voice note: the note follows it at once. */
const VOICE_START = 'Te lo cuento en una nota de voz.';

export default function NuevoAgente() {
  const { draft: draftId } = useLocalSearchParams<{ draft?: string }>();
  const { active } = useActiveOrg();
  if (!active) return null;
  if (active.role !== 'owner') return <Notice title="Solo quien es propietario de la empresa incorpora agentes" />;
  return draftId ? <Drafting draftId={draftId} /> : <FirstStep orgId={active.id} />;
}

/** «¿Qué quieres que haga?»: what the person writes or says is the conversation's first message. */
function FirstStep({ orgId }: { orgId: string }) {
  const engine = useEngine();
  const { session } = useAuth();
  const me = session?.user.id;
  const [prefill, setPrefill] = useState<{ key: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The composer rides on the keyboard below the header, as in a chat; without it the keyboard covers it.
  const headerHeight = useHeaderHeight();

  const begin = async (firstMessage: string) => {
    setError(null);
    try {
      return await createAgentDraft(supabase, orgId, firstMessage);
    } catch (e) {
      setError(describeError(e).text);
      throw e;
    }
  };

  const send = async (text: string) => {
    const d = await begin(text);
    if (engine) letAgentAnswer(engine, d.threadId);
    router.setParams({ draft: d.id });
  };

  const sendVoice = async (note: RecordedNote) => {
    if (!me) throw new Error('not signed in');
    const d = await begin(VOICE_START);
    try {
      // It shows on its way in the draft's conversation; once transcribed, the main agent answers it (voiceNotes.ts).
      await enqueueNote(me, `thread:${d.threadId}`, note);
    } finally {
      router.setParams({ draft: d.id });
    }
  };

  return (
    <View className="flex-1 bg-surface">
      <KeyboardColumn offset={headerHeight} padsSafeArea>
        <ScrollView className="flex-1" contentContainerClassName="px-6 pt-4 pb-6" keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" className="font-display text-title text-ink">
            ¿Qué quieres que haga?
          </Text>
          <Text className="mt-2 text-base text-muted">Cuéntalo con tus palabras, escrito o en un audio. Lo preparáis juntos en una conversación, y no empieza hasta que tú lo digas.</Text>
          <Text className="mt-8 text-footnote font-semibold text-muted">Por ejemplo</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Por ejemplo" className="mt-2 flex-row flex-wrap gap-2">
            {AGENT_EXAMPLES.map((x) => (
              <Chip key={x.label} testID={`example-${x.label}`} label={x.label} on={prefill?.text === x.text} onPress={() => setPrefill({ key: `${x.label}-${Date.now()}`, text: x.text })} />
            ))}
          </View>
          <ErrorText>{error}</ErrorText>
        </ScrollView>
        <Composer
          placeholder="Qué quieres que haga"
          names={[]}
          onSend={send}
          holdsUntilSent
          onVoiceNote={engine ? (note) => sendVoice(note) : undefined}
          prefill={prefill}
          draftKey={me ? draftKey(me, orgId, 'nuevo-agente') : null}
        />
      </KeyboardColumn>
    </View>
  );
}

/** The agent being adjusted, above its conversation: as it is now, and the way to its sheet. */
function AdjustedAgent({ agent }: { agent: Agent }) {
  const c = usePalette();
  return (
    <Pressable
      testID="adjusted-agent"
      accessibilityRole="button"
      accessibilityLabel={`${agent.name}. ${agentJob(agent)}`}
      accessibilityHint="Abre su ficha"
      onPress={() => router.push(`/agente/${agent.id}/ajustes`)}
      className="min-h-11 flex-row items-center rounded-3xl bg-card px-4 py-3 active:opacity-80"
    >
      <AgentFace ghost={agent.ghost} appearance={agent.appearance} size={44} />
      <View className="ml-3 flex-1">
        <Text className="font-display-medium text-title3 text-ink" numberOfLines={1}>
          {agent.name}
        </Text>
        <Text className="mt-0.5 text-footnote text-muted" numberOfLines={2}>
          {agentJob(agent)}
        </Text>
      </View>
      <Icon icon={CaretRight} size={18} color={c.muted} />
    </Pressable>
  );
}

/** The card on top, the conversation with the main agent below, and «Que empiece» until the agent works. */
function Drafting({ draftId }: { draftId: string }) {
  const { session } = useAuth();
  const me = session?.user.id;
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const desktop = useIsDesktop();
  const headerHeight = useHeaderHeight();
  const engine = useEngine();
  const { draft, error: draftError, reload: reloadDraft } = useAgentDraft(draftId);
  const { items: agents, reload: reloadAgents, loading: agentsLoading } = useAgents(orgId);
  const { members } = useMembers(orgId);
  const chat = useDraftChat(draft?.threadId ?? null);
  const [actionError, setActionError] = useActionError();
  const [starting, setStarting] = useState(false);
  const [trying, setTrying] = useState(false);
  const { startAt, onStarted, jumpRef, jumpTo } = useGoToMessage(chat.reach, undefined, setActionError);

  // While the conversation is on screen, its pushes aren't shown.
  const { setOnScreen } = usePush();
  useFocusEffect(
    useCallback(() => {
      setOnScreen(`/nuevo-agente?draft=${draftId}`);
      return () => setOnScreen(null);
    }, [draftId, setOnScreen]),
  );

  // Each reply the main agent finishes may have written the draft: read it again, in case its change came
  // before the subscription was live (useAgentDraft).
  const repliesDone = chat.messages.filter((m) => m.authorKind === 'agent' && m.state !== 'working').length;
  useEffect(() => {
    if (repliesDone > 0) reloadDraft();
  }, [repliesDone, reloadDraft]);
  // Approving a change here, or putting it back, changes the agent on top: read it again each time.
  const decided = chat.messages.reduce((n, m) => n + m.parts.filter(isActionPart).reduce((k, p) => k + (p.status === 'done' ? 1 : 0) + (p.undoneBy ? 1 : 0), 0), 0);
  useEffect(() => {
    if (decided > 0) void reloadAgents();
  }, [decided, reloadAgents]);

  // The person's first words were sent before this screen opened, so the main agent's first answer can land
  // before the conversation's subscription is live: read the conversation again while it is awaited.
  const threadId = draft?.threadId ?? null;
  const { expectReply } = chat;
  useEffect(() => {
    if (threadId) expectReply();
  }, [threadId, expectReply]);

  const main = agents.find(isMainAgent);
  const ghostOf = useMemo(() => Object.fromEntries(agents.map((a) => [a.id, lookOf(a)])), [agents]);
  const names = useMemo(() => agents.map((a) => a.name), [agents]);
  const owners = useMemo(() => members.filter((m) => m.role === 'owner').map((m) => m.displayName), [members]);
  // Connecting an account the agent will need, right here (connector-in-chat.md).
  const asks = useAccountAsks({ orgId, messages: chat.messages, agents, reloadAgents, owners, isOwner: true, returnPath: 'nuevo-agente' });
  const guides = useGuideCards({ messages: chat.messages, isOwner: true, owners, canTalk: true });
  const decide = useMemo(
    () => async (actionId: string, decision: 'approve' | 'reject', edits?: Record<string, string>) => {
      if (!engine) throw new Error('not signed in');
      await decideAction(engine, actionId, decision, edits);
    },
    [engine],
  );
  const ma = useMessageActions({
    messages: chat.messages,
    reactions: chat.reactions,
    actions: chat.actions,
    me,
    canWrite: true,
    pinned: chat.pinned,
    pinnedOlder: chat.pinnedOlder,
    agents: [],
    send: chat.send,
    sendVoice: engine ? chat.sendVoice : undefined,
    jumpTo,
    onError: setActionError,
    sendFiles: engine ? chat.sendFiles : undefined,
  });

  const { itemProps } = ma;
  const { retryTranscript, stop } = chat;
  const writingId = writingReply(chat.messages)?.id;
  const renderMessage = useCallback<RenderMessage>(
    (row, ticks) => (
      <MessageView
        message={row.message}
        mine={row.message.authorKind === 'person' && row.message.authorUserId === me}
        look={row.message.authorAgentId ? ghostOf[row.message.authorAgentId] : undefined}
        showAuthor={row.first}
        ticks={ticks}
        unplayed={row.unread}
        names={names}
        canDecide
        onDecide={decide}
        {...cardControls(row.message, { asks, guides })}
        onRetryTranscript={retryTranscript}
        me={me}
        onStop={row.message.id === writingId ? stop : undefined}
        {...itemProps(row.message)}
      />
    ),
    [me, ghostOf, names, decide, asks, guides, retryTranscript, writingId, stop, itemProps],
  );

  const start = async () => {
    if (!engine || !draft) return;
    setStarting(true);
    setActionError(null);
    try {
      const { agentId } = await startAgentDraft(engine, draft.id);
      // It introduces itself in its chat, as an agent added any other way; without it the chat opens quiet.
      const hello = await agentHello(engine, agentId).catch(() => null);
      if (hello) letAgentAnswer(engine, hello.threadId);
      router.replace(`/chat/${agentId}`);
    } catch (e) {
      setActionError(describeError(e).text);
      setStarting(false);
    }
  };

  // «Probar»: the draft runs once with only the tools that read; its answer lands in the card, and the
  // conversation says why when none came.
  const tryIt = async () => {
    if (!engine || !draft) return;
    setTrying(true);
    setActionError(null);
    try {
      await tryAgentDraft(engine, draft.id);
    } catch (e) {
      setActionError(describeError(e).text);
    } finally {
      setTrying(false);
    }
  };

  if (draft === undefined) return <Loading />;
  if (draft === null) return <Notice title="No encontramos este agente a medio crear" body={draftError ?? 'Puede que alguien lo haya descartado.'} />;
  if (draft.status === 'abandoned') return <Notice title="Este agente a medio crear se descartó" body="Puedes empezar otro desde Equipo." />;
  // Once it works, this conversation adjusts it.
  const adjusted = draft.status === 'started' ? (agents.find((a) => a.id === draft.agentId) ?? null) : null;
  if (draft.status === 'started' && !adjusted) {
    return agentsLoading ? <Loading /> : <Notice title="Este agente ya no está en el equipo" body="Puedes crear otro desde Equipo." />;
  }

  const ready = canStartDraft(draft);
  const mainName = main?.name ?? 'Dirección';
  const card = adjusted ? <AdjustedAgent agent={adjusted} /> : <DraftCard draft={draft} startOpen={desktop} />;
  const conversation = (
    <KeyboardColumn offset={headerHeight} padsSafeArea>
      {chat.loading ? (
        <Loading />
      ) : adjusted && !chat.messages.length ? (
        <View className="flex-1 justify-center px-8">
          <Text className="text-center text-base text-muted">
            Cuéntale a {mainName} qué quieres que cambie en cómo trabaja {adjusted.name}. Te propondrá el cambio y no se hace hasta que lo apruebes.
          </Text>
        </View>
      ) : (
        <ChatList
          messages={chat.messages}
          me={me}
          openedAt={chat.openedAt}
          readByAll={chat.readByAll}
          jumpRef={jumpRef}
          startAt={startAt}
          onStarted={onStarted}
          onReachStart={chat.loadOlder}
          renderMessage={renderMessage}
        />
      )}
      <ChatError texts={[chat.error, actionError]} />
      {adjusted ? null : (
        <View className="px-4 pb-1 pt-2">
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Button testID="draft-try" variant="secondary" label="Probar" disabled={!ready || !engine || starting} busy={trying} onPress={() => void tryIt()} />
            </View>
            <View className="flex-[2]">
              <Button testID="draft-start" label="Que empiece" disabled={!ready || !engine || trying} busy={starting} onPress={() => void start()} />
            </View>
          </View>
          {!ready ? (
            <View className="mt-1 self-center rounded-lg bg-chip px-3 py-1">
              <Text className="text-center text-footnote text-muted">Cuando tenga nombre e instrucciones</Text>
            </View>
          ) : null}
        </View>
      )}
      <Composer
        placeholder={`Escribe a ${mainName}`}
        names={[]}
        onSend={ma.send}
        onVoiceNote={ma.sendVoice}
        above={ma.above}
        prefill={ma.prefill}
        onAttach={ma.attach ? (k) => void ma.attach!(k) : undefined}
        attached={ma.attached}
        draftKey={me && orgId ? draftKey(me, orgId, `draft:${draftId}`) : null}
      />
    </KeyboardColumn>
  );

  return (
    <View className="flex-1 bg-surface">
      <Wallpaper />
      <Stack.Screen options={{ title: adjusted ? `Ajustar a ${adjusted.name}` : draft.name?.trim() || 'Nuevo agente' }} />
      {ma.pinnedBar}
      {desktop ? (
        <View className="flex-1 flex-row">
          <ScrollView style={{ width: 360, flexGrow: 0 }} contentContainerClassName="p-4">
            {card}
          </ScrollView>
          <View className="flex-1">{conversation}</View>
        </View>
      ) : (
        <View className="flex-1">
          <View className="px-3 pt-3">{card}</View>
          {conversation}
        </View>
      )}
      {ma.overlays}
    </View>
  );
}
