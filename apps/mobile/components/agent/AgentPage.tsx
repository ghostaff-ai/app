import { describeError } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { agentJob, answerPhotoProposal } from '@ghostaff/shared/services';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { AgentCollections } from '@/components/collection/CollectionView';
import { DecisionCard } from '@/components/DecisionCard';
import { GhostViewer } from '@/components/ghost/GhostViewer';
import { GearSix, Icon } from '@/components/icons';
import { PhotoView } from '@/components/photo/PhotoView';
import { ProposalView } from '@/components/photo/ProposalView';
import { StageTag } from '@/components/team/StageTag';
import { ErrorText } from '@/components/ui';
import { firstLine, shortTime } from '@/lib/chat';
import { decisionHref } from '@/lib/deck';
import { useAgentOverview } from '@/lib/hooks/useAgentOverview';
import { useCollections } from '@/lib/hooks/useCollections';
import { useEngine } from '@/lib/hooks/useConnections';
import { inboxChanged } from '@/lib/hooks/useDecisions';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useIsDesktop } from '@/lib/layout';
import { departmentUnlessNamed } from '@/lib/team';
import { agentTag } from '@/lib/team/status';
import { usePalette } from '@/lib/theme';

// An agent's desk (sede-and-trays.md, decision 2): live in 3D on top (drag to
// spin it, tap to make it hop) with what it is doing, then what it keeps
// (its photo, agent-photo.md), what waits for you from it (tap one to answer
// it), its collections (a board by stage, sede-and-trays.md) and what its runs
// of the last week say they did. On a phone it is the
// «Su mesa» side of the agent (agente/[id].tsx); on a desktop it stands beside
// the agent's chat (chat/[agent].tsx), with its settings' gear on top, since
// the header there is the chat's.

export function AgentPage({
  agent,
  level,
  beside = false,
  header,
  refreshKey,
}: {
  agent: Agent;
  /** What the person may do with the agent: talk answers its photo's proposal. */
  level: 'none' | 'read' | 'talk' | undefined;
  /** Beside the chat on a desktop: the gear sits on the page. */
  beside?: boolean;
  /** Drawn above everything, inside the scroll (the phone's switch). */
  header?: React.ReactNode;
  /**
   * Changes when something moves in the chat beside it on a desktop (that screen stays in focus the
   * whole time): the page reads again what waits, what it did and its photo.
   */
  refreshKey?: string;
}) {
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const [focused, setFocused] = useState(true);
  const overview = useAgentOverview(orgId, agent.id);
  const c = usePalette();
  const engine = useEngine();
  const [answering, setAnswering] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const collections = useCollections(agent.id);
  const desktop = useIsDesktop();
  const { reload: reloadOverview } = overview;
  const { reload: reloadCollections } = collections;
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void reloadOverview();
      void reloadCollections();
      return () => setFocused(false);
    }, [reloadOverview, reloadCollections]),
  );
  useEffect(() => {
    if (refreshKey === undefined) return;
    void reloadOverview();
    void reloadCollections();
  }, [refreshKey, reloadOverview, reloadCollections]);

  const department = departmentUnlessNamed(agent);
  const tag = agentTag({ waiting: overview.waiting.length, working: overview.working, unread: false });
  const photo = overview.photo;
  const proposal = photo?.proposal ?? null;
  const answer = async (a: 'add' | 'decline') => {
    if (!proposal || !engine) return;
    setAnswering(true);
    setAnswerError(null);
    try {
      await answerPhotoProposal(engine, agent.id, proposal.title, a);
      inboxChanged();
      await reloadOverview();
    } catch (e) {
      setAnswerError(describeError(e).text);
    } finally {
      setAnswering(false);
    }
  };

  return (
    <ScrollView testID="agent-page" className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12">
      {header}
      {beside ? (
        <View className="flex-row justify-end pt-2">
          <Pressable
            testID="agent-settings"
            accessibilityRole="button"
            accessibilityLabel={`Ajustes de ${agent.name}`}
            onPress={() => router.push(`/agente/${agent.id}/ajustes`)}
            hitSlop={6}
            className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
          >
            <Icon icon={GearSix} size={22} color={c.ink} />
          </Pressable>
        </View>
      ) : null}
      {/* The ghost scrolls away with the page, so a long page isn't half ghost (Jaime, 2026-11-27).
          Its viewer tells the drags apart: sideways spins it, up and down scrolls the page. */}
      <View className="-mx-5" style={{ height: beside ? 180 : 190 }}>
        <GhostViewer ghost={agent.ghost} active={focused} halo />
        {tag ? (
          <View pointerEvents="none" className="absolute left-0 right-0 top-2 items-center">
            <StageTag tag={tag} />
          </View>
        ) : null}
      </View>
      {department ? <Text className="text-center text-footnote font-medium text-muted">{department}</Text> : null}
      <Text className="mt-1.5 text-center text-[17px] leading-6 text-ink">{agentJob(agent)}</Text>

      {photo && (photo.blocks.length > 0 || photo.error || proposal) ? (
        <View testID="agent-photo" className="mt-6">
          <PhotoView photo={photo} agentName={agent.name} />
          {proposal ? (
            <ProposalView proposal={proposal} agentName={agent.name} canAnswer={level === 'talk'} busy={answering} error={answerError} onAnswer={(a) => void answer(a)} />
          ) : null}
        </View>
      ) : null}

      {overview.waiting.length > 0 ? (
        <View testID="agent-waiting" className="mt-5">
          <Text className="mb-2 ml-1 text-footnote text-muted">{overview.waiting.length === 1 ? 'Te espera' : 'Te esperan'}</Text>
          {overview.waiting.map((d) => (
            <DecisionCard key={d.id} decision={d} onPress={() => router.push(decisionHref(d))} />
          ))}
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
      <ErrorText>{answerError && !proposal ? answerError : null}</ErrorText>
    </ScrollView>
  );
}
