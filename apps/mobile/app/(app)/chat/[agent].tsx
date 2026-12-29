import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { interviewLine, isWayKey, messageText, shortNext, soonest } from '@ghostaff/shared';
import { agentJob, decideAction, dictateNote, offerInterview, undoSettingChange } from '@ghostaff/shared/services';
import { AgentPage } from '@/components/agent/AgentPage';
import { type SwapHandle, SwapPanes, type SwapSide } from '@/components/agent/SwapPanes';
import { OtherSideBar } from '@/components/chat/OtherSideBar';
import { Wallpaper } from '@/components/chat/Wallpaper';
import { WallpaperNote } from '@/components/chat/WallpaperNote';
import { ChatDock } from '@/components/chat/ChatDock';
import { ChatList, type RenderMessage } from '@/components/chat/ChatList';
import { ChatMenu } from '@/components/chat/ChatMenu';
import { Composer, ReadOnlyComposer, UnknownComposer } from '@/components/chat/Composer';
import { cardControls, MessageView } from '@/components/chat/Message';
import { ChartLineUp, ChatsCircle, Clock, Icon, MagnifyingGlass } from '@/components/icons';
import { ChatShapes } from '@/components/Skeleton';
import { Button, Notice } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { ChatSearch } from '@/components/chat/ChatSearch';
import { agentIdsNamed, firstLine, typingLine } from '@/lib/chat';
import { useAgentOverview } from '@/lib/hooks/useAgentOverview';
import { useCountWidgets } from '@/lib/hooks/useCountWidgets';
import { useAccountAsks } from '@/lib/hooks/useAccountAsks';
import { ChatAgentContext } from '@/lib/chatAgent';
import { useAgents } from '@/lib/hooks/useAgents';
import { useDeadEnd } from '@/lib/hooks/useErrorLog';
import { useActionError } from '@/lib/hooks/useActionError';
import { useGoToMessage } from '@/lib/hooks/useGoToMessage';
import { useGuideCards } from '@/lib/hooks/useGuideCards';
import { ChatError } from '@/components/chat/ChatError';
import { GrowthLine } from '@/components/growth/GrowthLine';
import { useGrowth, useGrowthGain } from '@/lib/hooks/useGrowth';
import { useMessageActions } from '@/lib/hooks/useMessageActions';
import { useQuickPicks } from '@/lib/hooks/useQuickPicks';
import { useEngine } from '@/lib/hooks/useConnections';
import { useAgentChat, useMembers, useMyLevels, useTyping, writingReply } from '@/lib/hooks/useChat';
import { useRoutines } from '@/lib/hooks/useRoutines';
import { useInterview } from '@/lib/hooks/useInterview';
import { useWaysIn } from '@/lib/hooks/useWaysIn';
import { useWhenChatMoves } from '@/lib/hooks/useWhenChatMoves';
import { type WayInControls } from '@/components/chat/WayInCard';
import { WAY_SCREENS } from '@/lib/waysIn';
import { shouldOfferInterview } from '@/lib/interviewOffer';
import { draftKey } from '@/lib/drafts';
import { dismissKeyboard, KeyboardColumn } from '@/lib/keyboard';
import { DESK_PANES, useIsDesktop } from '@/lib/layout';
import { Pane, PaneGroup, PaneHandle } from '@/components/desktop/Panes';
import { agentAtWork } from '@/components/chat/working/steps';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { refusedLine, useIncomingShare } from '@/lib/share/incoming';
import { usePush } from '@/lib/push/PushProvider';
import { loadAskState, saveDecline, shouldAsk, type AskState } from '@/lib/push/softAsk';
import { agentSubtitle, lookOf } from '@/lib/team';
import { usePalette } from '@/lib/theme';
import { AgentFace } from '@/components/ghost/AgentFace';

// An agent's one chat (group-chat-per-agent.md), opened straight from its card
// in Equipo: one long conversation, as in a WhatsApp group, with what the agent
// did on its own in it too. Everyone who may see the agent reads it, and
// whoever may talk to it writes, each message signed. On a
// desktop its desk stands beside the chat (sede-and-trays.md, decision 2),
// and either drags wider or folds away (resizable-panes.md).
// The agent's name on top opens its sheet (agente/[id]/ajustes.tsx), as a
// WhatsApp group's does its info: its settings, its desk, who is in the chat. The mic sends voice notes (voice.md), here only: no engine, no mic.
// The clock on the right is the agent's routines (agent-routines.md): an
// outline when the person has none with it, the next one's day and hour
// when they do (the time itself only on a desktop); it opens them.
// On a phone its widgets are the chat's other side, a swipe away (SwapPanes) or on the chart beside them.

// Spaces whose interview Dirección was asked to offer in this app session (direccion-goes-after-you.md):
// once, whatever came of it; the engine also offers it only once.
const interviewAsked = new Set<string>();

// Where the header's title starts (react-navigation's web header): after the
// back arrow, which a chat has everywhere (on a desktop it leads to the Sede).
const HEADER_START_BACK = 56;

// Under the person's first message of the session, once: would they like to be
// told when the agent answers? «Sí» opens the phone's own dialog; «Ahora no» is
// remembered (softAsk.ts). Never on the web, where there is nothing to turn on.
function PushAsk({ onAnswered }: { onAnswered: () => void }) {
  const { ask } = usePush();
  return (
    <View testID="push-ask" className="mx-2 mb-2 rounded-2xl bg-chip px-3 py-2">
      <Text className="text-footnote text-muted">¿Te aviso cuando te conteste?</Text>
      <View className="mt-1 flex-row gap-2">
        <Button
          label="Sí, avísame"
          variant="secondary"
          size="small"
          onPress={() => {
            onAnswered();
            void ask();
          }}
        />
        <Button
          label="Ahora no"
          variant="plain"
          size="small"
          onPress={() => {
            onAnswered();
            void saveDecline(new Date());
          }}
        />
      </View>
    </View>
  );
}

export default function Chat() {
  // `m`: a message to open the chat at, from a card's «Ver en el chat» (card-screen.md, PR 4).
  // `ver=widgets`: the agent's widgets rather than its chat, on a phone.
  const { agent: agentId, m: openAt, ver } = useLocalSearchParams<{ agent: string; m?: string; ver?: string }>();
  const { session } = useAuth();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const desktop = useIsDesktop();
  const [side, setSide] = useState<SwapSide>(ver === 'widgets' ? 'widgets' : 'chat');
  // On a phone the widgets hide the chat: what arrives in it meanwhile isn't read, and its push shows.
  const onWidgets = !desktop && side === 'widgets';
  const { items: agents, loading: agentsLoading, reload: reloadAgents } = useAgents(orgId);
  const { members } = useMembers(orgId);
  const { levels, loading: levelsLoading, ready: levelsReady, error: levelsError, reload: reloadLevels } = useMyLevels(orgId);
  const { chatId, messages, openedAt, readByAll, reactions, actions, pinned, pinnedOlder, sendFiles, stop, loadOlder, reach, loading, error, send, sendVoice, retryTranscript } = useAgentChat(orgId, agentId ?? null, openAt, onWidgets);
  const [actionError, setActionError] = useActionError();
  const { searching, setSearching, startAt, onStarted, pick, jumpRef, jumpTo } = useGoToMessage(reach, openAt, setActionError);
  // How tall the composer and what floats with it is, for the messages to end above it.
  const [dock, setDock] = useState(0);
  const { items: routines, reload: reloadRoutines } = useRoutines(orgId, agentId ?? null);
  const palette = usePalette();
  const headerHeight = useHeaderHeight();
  // The header's title gets what react-navigation thinks one icon on the right
  // leaves it; ours has two, and a clock that may carry a time. Without a cap of
  // its own a long name or subtitle pushes the clock off a 375-px screen, so the
  // title gets the screen's width (the chat's pane on a desktop) less the back
  // arrow and what the icons really take.
  const { width: windowWidth } = useWindowDimensions();
  const [screenWidth, setScreenWidth] = useState<number | null>(null);
  const [rightWidth, setRightWidth] = useState(88);
  const titleMax = Math.max(96, Math.min(260, (screenWidth ?? windowWidth) - HEADER_START_BACK - rightWidth - 16));
  const engine = useEngine();
  const overview = useAgentOverview(orgId, agentId);
  const [hiddenSince, setHiddenSince] = useState<number | null>(ver === 'widgets' ? Date.now() : null);
  const swap = useRef<SwapHandle>(null);
  const onSide = useCallback((next: SwapSide) => {
    setSide(next);
    setHiddenSince(next === 'widgets' ? Date.now() : null);
    if (next === 'widgets') void dismissKeyboard();
  }, []);
  // The same screen asked again for its widgets, as its sheet's row does.
  useEffect(() => {
    if (ver !== 'widgets') return;
    swap.current?.go('widgets');
    // Asked for once: without this, asking again after going back to the chat would change nothing.
    router.setParams({ ver: undefined });
  }, [ver]);
  const [focused, setFocused] = useState(true);
  useCountWidgets(orgId, agentId, overview.photo, focused && (desktop || onWidgets), desktop ? 'desktop' : 'phone');
  // While this chat is on screen, a push for its reply isn't shown.
  const { permission, setOnScreen } = usePush();
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useFocusEffect(
    useCallback(() => {
      if (onWidgets) return;
      setOnScreen(`/chat/${agentId}`);
      return () => setOnScreen(null);
    }, [agentId, onWidgets, setOnScreen]),
  );

  // Asking for notifications: after the first message sent in this session, if the policy allows.
  const [sentOne, setSentOne] = useState(false);
  const [askState, setAskState] = useState<AskState | null>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    void loadAskState().then(setAskState);
  }, []);
  const sendAndNote = useCallback(
    async (text: string, quoted?: string | null) => {
      await send(text, quoted);
      setSentOne(true);
    },
    [send],
  );
  const showPushAsk = sentOne && !asked && askState !== null && shouldAsk(permission, askState, new Date());

  const me = session?.user.id;
  const agent = agents.find((a) => a.id === agentId);
  const names = useMemo(() => [...agents.map((a) => a.name), ...members.filter((m) => m.userId !== me).map((m) => m.displayName)], [agents, members, me]);
  const ghostOf = useMemo(() => Object.fromEntries(agents.map((a) => [a.id, lookOf(a)])), [agents]);
  const owner = members.find((m) => m.role === 'owner' && m.userId !== me)?.displayName ?? null;
  const isOwner = active?.role === 'owner';
  const owners = useMemo(() => members.filter((m) => m.role === 'owner').map((m) => m.displayName), [members]);
  const asks = useAccountAsks({ orgId, messages, agents, reloadAgents, owners, isOwner, returnPath: `chat/${agentId}` });
  const canTalk = !!agent && levels[agent.id] === 'talk';
  // Not known is not «no»: without it, the chat can't say that the person may only read.
  const levelKnown = !!agent && (agent.id in levels || (levelsReady && !levelsError));
  const guides = useGuideCards({ messages, isOwner, owners, canTalk });
  // The card updates itself when the engine rewrites the message.
  const decide = useMemo(
    () => async (actionId: string, decision: 'approve' | 'reject', edits?: Record<string, string>) => {
      if (!engine) throw new Error('not signed in');
      await decideAction(engine, actionId, decision, edits);
      // An approved routine shows on the clock at once.
      void reloadRoutines();
    },
    [engine, reloadRoutines],
  );
  const undo = useMemo(
    () => async (actionId: string) => {
      if (!engine) throw new Error('not signed in');
      const out = await undoSettingChange(engine, actionId);
      // A routine put back shows on the clock at once.
      void reloadRoutines();
      return out;
    },
    [engine, reloadRoutines],
  );
  const routineTitles = useMemo(() => Object.fromEntries(routines.map((r) => [r.id, r.title])), [routines]);
  const questions = useMemo(() => new Set(routines.filter((r) => r.checkIn).map((r) => r.id)), [routines]);
  const myName = members.find((m) => m.userId === me)?.displayName ?? '';
  const typing = useTyping(chatId, me ? { userId: me, name: myName } : null);
  const typingNow = typingLine(typing.others);
  // What the agent is doing now, under its name (agent-working-look.md, decision 4).
  const atWork = useMemo(() => (agentId ? agentAtWork(messages, agentId) : null), [messages, agentId]);
  // Forwarding goes to the other agents the person may talk to.
  const forwardTo = useMemo(() => agents.filter((a) => a.id !== agentId && levels[a.id] === 'talk'), [agents, agentId, levels]);
  const ma = useMessageActions({
    chat: agentId,
    messages,
    reactions,
    actions,
    me,
    canWrite: canTalk,
    pinned,
    pinnedOlder,
    agents: forwardTo,
    send: sendAndNote,
    sendVoice: engine ? (note, tagged, quoted) => sendVoice(note, agentIdsNamed(agents, tagged), quoted) : undefined,
    dictate: engine ? (org, note) => dictateNote(engine, org, note.audio, note.mimeType) : undefined,
    jumpTo,
    onError: setActionError,
    // Files go to a chat that exists: a new agent's opens with its hello.
    sendFiles: engine ? sendFiles : undefined,
  });
  const next = soonest(routines, new Date());

  // What another app shared and the person sent here (compartir.tsx): ready to go, once the chat is loaded.
  const incoming = useIncomingShare();
  const shared = incoming.share?.to === agentId ? incoming.share : null;
  useEffect(() => {
    if (!shared || loading || !agent) return;
    incoming.clear();
    if (!ma.offer(shared.files, shared.text)) setActionError('Este chat no puede recibir archivos.');
    else if (shared.refused.length) setActionError(refusedLine(shared.refused));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, loading, agent]);

  // Dirección's interview of the space: its progress on top while it goes on, and offered once to a space
  // that never had one, the first time its chat is opened with something in it (a new space's starts with it).
  const isMain = !!agent?.isMain;
  const interview = useInterview(isMain ? orgId : null);
  const reloadInterview = interview.reload;
  // Read again as the chat moves: a new message, or Dirección's reply finishing (it marks topics as it writes).
  const lastMessage = messages[messages.length - 1];
  const lastKey = lastMessage ? `${lastMessage.id}:${lastMessage.state}` : loading ? null : '';
  // Dirección's proposals of ways in (direccion-goes-after-you.md): how each was answered, read as the chat moves.
  const { rows: wayRows, reload: reloadWays, answer: answerWay } = useWaysIn(isMain ? orgId : null);
  // Dirección's level, on its ghost and in the «+1» line (decision 8), counted again as the chat moves.
  const { growth, answered: growthAnswered, reload: reloadGrowth } = useGrowth(isMain ? orgId : null);
  const lastFromPerson = useMemo(() => [...messages].reverse().find((m) => m.authorKind === 'person')?.id ?? null, [messages]);
  const gain = useGrowthGain(isMain ? orgId : null, growth, growthAnswered, lastFromPerson);
  useWhenChatMoves(
    agentId,
    lastKey,
    useCallback(() => {
      if (!isMain) return;
      void reloadInterview();
      void reloadWays();
      void reloadGrowth();
    }, [isMain, reloadInterview, reloadWays, reloadGrowth]),
  );
  const waysIn = useMemo<WayInControls | undefined>(
    () =>
      canTalk
        ? {
            row: (way) => (isWayKey(way) ? wayRows[way] : undefined),
            answer: (way, a) => (isWayKey(way) ? answerWay(way, a) : Promise.resolve()),
            go: async (way) => {
              if (!isWayKey(way)) return;
              await answerWay(way, 'yes');
              const where = WAY_SCREENS[way];
              if (where) router.push(where);
            },
          }
        : undefined,
    [canTalk, wayRows, answerWay],
  );
  const offer = shouldOfferInterview({
    orgId,
    agent,
    canTalk,
    engineReady: !!engine,
    loaded: interview.loaded,
    hasInterview: !!interview.interview,
    messages,
    asked: interviewAsked,
  });
  useEffect(() => {
    if (!offer || !engine || !orgId || !agent) return;
    interviewAsked.add(orgId);
    void offerInterview(engine, agent.id)
      .then(() => reloadInterview())
      .catch(() => {});
  }, [offer, engine, orgId, agent, reloadInterview]);
  const interviewing = interview.interview?.status === 'open' && active ? interviewLine(active.kind, interview.interview.covered) : null;
  const lastId = lastMessage?.id ?? null;
  const quick = useQuickPicks({ last: canTalk ? (lastMessage ?? null) : null, answer: ma.answer, send: ma.send, sendVoice: ma.sendVoice, editing: !!ma.prefill || ma.answering, onError: setActionError });

  const { itemProps } = ma;
  const { controls: quickControls } = quick;
  const writingId = writingReply(messages)?.id;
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
        canDecide={isOwner}
        onDecide={decide}
        onUndo={undo}
        {...cardControls(row.message, { asks, guides, waysIn })}
        onRetryTranscript={retryTranscript}
        routineTitle={row.message.routineId ? routineTitles[row.message.routineId] : null}
        routineQuestion={!!row.message.routineId && questions.has(row.message.routineId)}
        me={me}
        quickPicks={canTalk && row.message.id === lastId ? quickControls : undefined}
        onStop={canTalk && row.message.id === writingId ? stop : undefined}
        {...itemProps(row.message)}
      />
    ),
    [me, ghostOf, names, isOwner, decide, undo, asks, guides, waysIn, retryTranscript, routineTitles, questions, canTalk, lastId, quickControls, writingId, stop, itemProps],
  );

  useDeadEnd(!agent && !agentsLoading && !levelsLoading && 'agent not found');

  if (!agent && (agentsLoading || levelsLoading)) {
    const shapes = (
      <View className="flex-1 bg-surface">
        <Wallpaper chat={agentId} />
        <ChatShapes composer />
      </View>
    );
    if (!desktop) return shapes;
    // Where the chat will be, beside its agent's desk.
    return (
      <View className="flex-1 flex-row bg-surface">
        <PaneGroup storageId={DESK_PANES.storageId}>
          <Pane {...DESK_PANES.desk} folds>
            {null}
          </Pane>
          <PaneHandle before={DESK_PANES.desk.id} after={DESK_PANES.chat.id} />
          <Pane {...DESK_PANES.chat} folds keepPixelSize>
            {shapes}
          </Pane>
        </PaneGroup>
      </View>
    );
  }
  if (!agent) return <Notice title="No encontramos este agente" body="Puede que ya no esté en el equipo, o que no tengas acceso." />;
  const showClock = agent.runner !== 'ordago_job' && (canTalk || routines.length > 0);
  const nextLabel = next ? shortNext(next, new Date(), next.timezone) : null;

  const chatBody = (
    <ChatAgentContext.Provider value={agent.id}>
      <Wallpaper chat={agentId} />
      {ma.pinnedBar}
      <KeyboardColumn offset={headerHeight} padsSafeArea>
        {/* The keyboard's room is padding on the column, which a floating child's `bottom` doesn't see: the dock goes by this one, which shrinks. */}
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1, paddingBottom: !searching && !loading && messages.length > 0 ? 0 : dock }}>
            {searching ? (
              <ChatSearch threadId={chatId} messages={messages} onClose={() => setSearching(false)} onPick={pick} />
            ) : loading ? (
              <ChatShapes />
            ) : messages.length === 0 ? (
              <View className="flex-1 items-center justify-center px-8">
                <AgentFace ghost={agent.ghost} appearance={agent.appearance} size={120} />
                <WallpaperNote>
                  <Text className="text-center font-display text-title2 text-ink">{agent.name}</Text>
                  <Text className="mt-1 text-center text-base text-muted">{agentJob(agent)}</Text>
                  <Text className="mt-6 text-center text-footnote text-muted">La ve todo el que tiene acceso a {agent.name}.</Text>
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
            <GrowthLine gain={gain} />
            {!desktop && canTalk && overview.photo?.proposal ? (
              <OtherSideBar
                testID="widget-proposal-bar"
                icon={ChartLineUp}
                lead="Te propone un widget"
                text={overview.photo.proposal.title}
                hint="Lo abre para añadirlo o no"
                onPress={() => swap.current?.go('widgets')}
              />
            ) : null}
            {showPushAsk ? <PushAsk onAnswered={() => setAsked(true)} /> : null}
            {canTalk ? (
              <Composer
                placeholder={quick.pending ? 'Añade algo, o envía lo marcado' : `Escribe a ${agent.name}`}
                names={names}
                onSend={quick.send}
                onVoiceNote={quick.sendVoice}
                above={ma.above}
                prefill={ma.prefill}
                focusKey={ma.focusKey}
                maxLength={ma.maxLength}
                onAttach={ma.attach ? (k) => void ma.attach!(k) : undefined}
                attached={ma.attached}
                onTyping={typing.say}
                draftKey={me && orgId && agentId ? draftKey(me, orgId, `agent:${agentId}`) : null}
                onPassword={asks.offerPassword}
              />
            ) : levelKnown ? (
              <ReadOnlyComposer note={owner ? `Pide acceso a ${owner}` : null} />
            ) : (
              <UnknownComposer onRetry={levelsError ? () => void reloadLevels() : null} />
            )}
          </ChatDock>
        </View>
      </KeyboardColumn>
      {ma.overlays}
    </ChatAgentContext.Provider>
  );

  const desk = <AgentPage agent={agent} level={levels[agent.id]} overview={overview} messages={messages} send={sendAndNote} chatError={desktop ? null : error} refreshKey={lastKey} />;
  const waits = !!overview.photo?.proposal && canTalk;
  // What the agent said while the chat was hidden: why it can't make a widget, for one.
  const answered = onWidgets && lastMessage?.authorKind === 'agent' && lastMessage.state !== 'working' && !!hiddenSince && Date.parse(lastMessage.createdAt) > hiddenSince ? lastMessage : null;
  const answeredText = answered ? firstLine(messageText(answered.parts)) || 'Míralo en el chat' : '';

  return (
    <View className="flex-1 flex-row bg-surface" onLayout={(e) => setScreenWidth(Math.round(e.nativeEvent.layout.width))}>
      <Stack.Screen
        options={{
          title: agent.name,
          // iOS 26 goes back from a swipe anywhere; here a swipe swaps the chat and the widgets. Its edge still goes back.
          fullScreenGestureEnabled: false,
          headerTitle: () => {
            const subtitle = typingNow ?? atWork ?? interviewing ?? agentSubtitle(agent, desktop);
            const face = <AgentFace ghost={agent.ghost} appearance={agent.appearance} size={28} />;
            const title = (
              <>
                {growth ? null : face}
                <View className="ml-2 flex-shrink">
                  <Text className="font-display text-base text-ink" numberOfLines={1}>
                    {agent.name}
                  </Text>
                  {subtitle ? (
                    <Text className={`text-caption ${!typingNow && atWork ? 'text-chat-accent' : 'text-muted'}`} numberOfLines={1}>
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
              </>
            );
            // Its name opens the agent's sheet, as a WhatsApp group's does its info: how it is set and who is in its chat.
            const name = (
              <Pressable
                testID="chat-agent"
                accessibilityRole="button"
                accessibilityLabel={agent.name}
                accessibilityHint="Abre su ficha: ante quién responde, quién lo ve, sus herramientas y cuándo trabaja"
                onPress={() => router.push(`/agente/${agent.id}/ajustes${chatId ? `?thread=${chatId}` : ''}`)}
                hitSlop={8}
                className="flex-row items-center active:opacity-60"
                style={{ maxWidth: growth ? titleMax - 36 : titleMax, flexShrink: 1 }}
              >
                {title}
              </Pressable>
            );
            if (!growth) return name;
            // Dirección's ghost carries its level, and opens what it comes from (direccion-goes-after-you.md, decision 8).
            return (
              <View className="flex-row items-center" style={{ maxWidth: titleMax }}>
                <Pressable
                  testID="chat-level"
                  accessibilityRole="button"
                  accessibilityLabel={`${agent.name}, nivel ${growth.level}`}
                  accessibilityHint="Abre de dónde sale su nivel"
                  onPress={() => router.push('/empresa/memoria')}
                  hitSlop={{ top: 8, bottom: 8, left: 8 }}
                  className="active:opacity-60"
                >
                  {face}
                  <View className="absolute -bottom-1 -right-1 min-w-4 items-center rounded-full bg-card px-1">
                    <Text className="text-ink" style={{ fontSize: 10, lineHeight: 14 }} maxFontSizeMultiplier={1.2}>
                      {growth.level}
                    </Text>
                  </View>
                </Pressable>
                {name}
              </View>
            );
          },
          headerRight: () => (
            <View className="flex-row items-center" onLayout={(e) => setRightWidth(Math.ceil(e.nativeEvent.layout.width))}>
              {desktop ? null : (
                <Pressable
                  testID="chat-swap"
                  accessibilityRole="button"
                  accessibilityLabel={onWidgets ? 'Ver el chat' : waits ? 'Ver sus widgets. Te propone uno' : 'Ver sus widgets'}
                  onPress={() => swap.current?.go(onWidgets ? 'chat' : 'widgets')}
                  hitSlop={6}
                  className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
                >
                  <Icon icon={onWidgets ? ChatsCircle : ChartLineUp} size={22} color={palette.ink} />
                  {waits && !onWidgets ? <View className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-waiting" /> : null}
                </Pressable>
              )}
              <ChatMenu
                items={[
                  {
                    key: 'search',
                    title: 'Buscar en el chat',
                    icon: MagnifyingGlass,
                    onPress: () => {
                      if (onWidgets) swap.current?.go('chat');
                      setSearching(true);
                    },
                  },
                  ...(showClock
                    ? [{ key: 'routines', title: 'Tareas programadas', subtitle: nextLabel ? `La próxima: ${nextLabel}` : null, icon: Clock, onPress: () => router.push(`/tareas-programadas/${agent.id}`) }]
                    : []),
                ]}
              />
            </View>
          ),
        }}
      />
      {desktop ? (
        <PaneGroup storageId={DESK_PANES.storageId}>
          <Pane {...DESK_PANES.desk} folds>
            {desk}
          </Pane>
          <PaneHandle before={DESK_PANES.desk.id} after={DESK_PANES.chat.id} />
          <Pane {...DESK_PANES.chat} folds keepPixelSize testID="chat-column" className="bg-surface">
            {chatBody}
          </Pane>
        </PaneGroup>
      ) : (
        <SwapPanes
          ref={swap}
          side={side}
          onSide={onSide}
          focused={focused}
          widgets={
            <View className="flex-1 bg-surface">
              {desk}
              {answered ? (
                <OtherSideBar testID="answered-bar" icon={ChatsCircle} lead={`${agent.name} te ha contestado`} text={answeredText} hint="Vuelve al chat" onPress={() => swap.current?.go('chat')} />
              ) : null}
            </View>
          }
          chat={
            <View testID="chat-column" className="flex-1 bg-surface">
              {chatBody}
            </View>
          }
        />
      )}
    </View>
  );
}
