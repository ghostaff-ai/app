import { describeError, nextStart } from '@ghostaff/shared';
import { useUnsaid } from '@/components/chat/ChatError';
import type { Agent, ChatMessage } from '@ghostaff/shared';
import { agentJob, answerPhotoProposal } from '@ghostaff/shared/services';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { AgentCollections } from '@/components/collection/CollectionView';
import { DecisionCard } from '@/components/DecisionCard';
import { GhostViewer } from '@/components/ghost/GhostViewer';
import { DayPanel } from '@/components/photo/DayPanel';
import { usePageScroll } from '@/components/photo/widget/pageScroll';
import { Widgets } from '@/components/photo/Widgets';
import { StageTag } from '@/components/team/StageTag';
import { ErrorText } from '@/components/ui';
import { firstLine, shortTime } from '@/lib/chat';
import { decisionHref } from '@/lib/deck';
import type { AgentOverview } from '@/lib/hooks/useAgentOverview';
import { useCollections } from '@/lib/hooks/useCollections';
import { useEngine } from '@/lib/hooks/useConnections';
import { inboxChanged } from '@/lib/hooks/useDecisions';
import { useWhenChatMoves } from '@/lib/hooks/useWhenChatMoves';
import { useIsDesktop } from '@/lib/layout';
import { departmentUnlessNamed } from '@/lib/team';
import { agentTag } from '@/lib/team/status';
import { count } from '@/lib/usage';
import { askedLately, pendingWidgetAsks, widgetAskText } from '@/lib/widgetAsks';

/** How often it looks again for a widget just asked for. */
const LOOK_AGAIN_MS = 15_000;

// An agent's desk (sede-and-trays.md, decision 2): its widgets (its photo, agent-photo.md), what waits
// for you from it (tap one to answer it), its collections (a board by stage, sede-and-trays.md) and what
// its runs of the last week say they did. It is the other side of the agent's chat (chat/[agent].tsx): a
// swipe away on a phone, where its widgets come first, and beside it on a desktop, under the agent live in
// 3D (drag to spin it, tap to make it hop). On a phone it is mounted out of sight beside the chat, so it draws only
// when something of its own changes (memo).

export const AgentPage = memo(function AgentPage({
  agent,
  level,
  overview,
  messages,
  send,
  chatError,
  refreshKey,
}: {
  agent: Agent;
  /** What the person may do with the agent: talk answers its photo's proposal. */
  level: 'none' | 'read' | 'talk' | undefined;
  overview: AgentOverview;
  /** The agent's chat, where widgets are asked for (widgetAsks.ts), and how to write in it. */
  messages: ChatMessage[];
  send: (text: string) => Promise<void>;
  /** What went wrong in the chat, said here where the chat isn't on screen. */
  chatError: string | null;
  /**
   * Changes when something moves in the chat beside it (that screen stays in focus the whole time):
   * the page reads again what waits, what it did and its photo. Null while the chat's history loads.
   */
  refreshKey: string | null;
}) {
  const [focused, setFocused] = useState(true);
  const engine = useEngine();
  const [answering, setAnswering] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  // While a finger is on a widget in edit mode the page holds still, so it moves the widget, not the page. In a browser
  // the widget itself says so (WidgetGrid.tsx), and the scrollbar stays.
  const [scrolls, setScrolls] = useState(true);
  const { page, props: scroller } = usePageScroll();
  const collections = useCollections(agent.id);
  const desktop = useIsDesktop();
  const { reload: reloadOverview } = overview;
  const { reload: reloadCollections } = collections;
  const reload = useCallback(() => {
    void reloadOverview();
    void reloadCollections();
  }, [reloadOverview, reloadCollections]);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      reload();
      return () => setFocused(false);
    }, [reload]),
  );
  useWhenChatMoves(agent.id, refreshKey, reload);

  const unsaid = useUnsaid();
  const asks = useMemo(() => (chatError ? [] : pendingWidgetAsks(messages, agent.id, new Date())), [chatError, messages, agent.id]);
  // Asked again on each tick, not only when a message arrives: the minutes are what end it, and nothing else may draw the page.
  const lately = askedLately(messages, new Date());
  const [, drawAgain] = useReducer((n: number) => n + 1, 0);
  const messagesNow = useRef(messages);
  messagesNow.current = messages;
  useEffect(() => {
    if (!lately || !focused) return;
    const t = setInterval(() => (askedLately(messagesNow.current, new Date()) ? void reloadOverview() : drawAgain()), LOOK_AGAIN_MS);
    return () => clearInterval(t);
  }, [lately, focused, reloadOverview]);

  const department = departmentUnlessNamed(agent);
  const tag = agentTag({ waiting: overview.waiting.length, working: overview.working });
  const photo = overview.photo;
  const proposal = photo?.proposal ?? null;
  // The widget it proposes is answered up among its widgets: not a second time here.
  const proposing = !!proposal;
  const cards = useMemo(
    () => overview.waiting.filter((d) => !proposing || !d.proposal).map((d) => <DecisionCard key={d.id} decision={d} onPress={() => router.push(decisionHref(d))} />),
    [overview.waiting, proposing],
  );
  // What its widgets tell that only the page knows. When it next starts is worked out as the page reads, not on a clock.
  const around = useMemo(
    () => ({ runs: overview.ended, waiting: overview.waiting.length, nextRun: nextStart(agent.schedule) }),
    [overview.ended, overview.waiting.length, agent.schedule],
  );
  const answer = async (a: 'add' | 'decline') => {
    if (!proposal || !engine) return;
    setAnswering(true);
    setAnswerError(null);
    try {
      await answerPhotoProposal(engine, agent.id, proposal.title, a);
      count(agent.orgId, 'widget_answered', { answer: a });
      inboxChanged();
      await reloadOverview();
    } catch (e) {
      setAnswerError(describeError(e).text);
    } finally {
      setAnswering(false);
    }
  };

  return (
    <ScrollView {...scroller} testID="agent-page" className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12" scrollEnabled={scrolls}>
      {desktop ? (
        <>
          {/* The ghost scrolls away with the page, so a long page isn't half ghost (Jaime, 2026-11-27).
              Its viewer tells the drags apart: sideways spins it, up and down scrolls the page. */}
          <View className="-mx-5" style={{ height: 190 }}>
            <GhostViewer ghost={agent.ghost} appearance={agent.appearance} name={agent.name} active={focused} halo />
            {tag ? (
              <View pointerEvents="none" className="absolute left-0 right-0 top-2 items-center">
                <StageTag tag={tag} />
              </View>
            ) : null}
          </View>
          {department ? <Text className="text-center text-footnote font-medium text-muted">{department}</Text> : null}
          <Text className="mt-1.5 text-center text-[17px] leading-6 text-ink">{agentJob(agent)}</Text>
        </>
      ) : null}

      <DayPanel agentId={agent.id} agentName={agent.name} settings={photo?.settings} refreshKey={refreshKey} />
      <Widgets
        photo={photo}
        agentId={agent.id}
        agentName={agent.name}
        canEdit={level === 'talk'}
        asks={asks}
        onAsk={async (title, words) => {
          await send(widgetAskText(title, words));
          count(agent.orgId, 'widget_asked', { what: title === null ? 'create' : 'change' });
        }}
        onMoved={(move) => count(agent.orgId, 'widget_moved', { move })}
        onEdited={(what) => count(agent.orgId, 'widget_edited', { what })}
        onDragging={Platform.OS === 'web' ? undefined : (d) => setScrolls(!d)}
        page={page}
        onAnswer={(a) => void answer(a)}
        answering={answering}
        answerError={answerError}
        onChanged={reloadOverview}
        around={around}
      />

      {cards.length > 0 ? (
        <View testID="agent-waiting" className="mt-5">
          <Text className="mb-2 ml-1 text-footnote text-muted">{cards.length === 1 ? 'Te espera' : 'Te esperan'}</Text>
          {cards}
        </View>
      ) : null}

      <AgentCollections state={collections} board={desktop} canMove={level === 'talk'} />

      {overview.runs.length > 0 ? (
        <View testID="agent-lately" className="mt-5">
          <Text className="mb-2 ml-1 text-footnote text-muted">Últimamente</Text>
          <View className="rounded-2xl bg-card px-4 py-1">
            {overview.runs.map((r, i) => (
              <View key={r.id} className={`py-3 ${i > 0 ? 'border-t border-line' : ''}`}>
                <Text className="text-base leading-[21px] text-ink" numberOfLines={3}>
                  {firstLine(r.summary ?? '')}
                </Text>
                <Text className="mt-1 text-footnote text-muted">{shortTime(r.finishedAt ?? r.startedAt)}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      <ErrorText>{unsaid(chatError) ?? (answerError && !proposal ? answerError : null)}</ErrorText>
    </ScrollView>
  );
});
