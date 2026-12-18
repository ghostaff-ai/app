import { MAIN_AGENT_NAME, type OrganizationKind, planColumns, planCounts, type PlanState, type PlanTask, spaceLook } from '@ghostaff/shared';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { ChatCircleDots, Icon, Microphone, PencilSimple, Plus, WarningCircle } from '@/components/icons';
import { MilestoneStrip } from '@/components/plan/MilestoneStrip';
import { ProposalsCard } from '@/components/plan/ProposalsCard';
import { TaskCard } from '@/components/plan/TaskCard';
import { SpaceButton } from '@/components/SpacesMenu';
import { Button, ErrorText, Loading, Notice, ScreenTitle, Segmented } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { todayIso } from '@/lib/format';
import { useAgents } from '@/lib/hooks/useAgents';
import { useMembers, useMyLevels, useThreads } from '@/lib/hooks/useChat';
import { useAgentsNow, usePlan } from '@/lib/hooks/usePlan';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import {
  EMPTY_COLUMN,
  isFirstDay,
  milestoneFocus,
  type MilestoneFocus,
  ownerLook,
  proposalGroups,
  proposalsUnder,
  STATE_TABS,
  stripFilter,
  planStrip,
  taskSignal,
} from '@/lib/plan';
import { useTabBarSpace, useTabScreenTop } from '@/lib/tabs';
import { GHOSTS, type GhostId, isGhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// Plan, the third tab (docs/plans/ongoing/roadmap.md, «The design» and «Pull request 2»): the company's months
// ahead and what is being done now. On top the strip of milestones, which is also the board's filter; under it,
// when one is picked, its line (when, how far, Dirección's word on it); then the three states as a segmented
// control (three columns on a desktop), Dirección's proposals as one card at the top of «Por hacer», and the
// tasks. «+» writes a task (plan/nueva). With nothing in it yet, the first day: tell Dirección, bring Trello,
// or write a milestone. Everything here is read from the database; every change goes through the engine.

export default function PlanTab() {
  const top = useTabScreenTop();
  const bottom = useTabBarSpace();
  const desktop = useIsDesktop();
  const c = usePalette();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const { session } = useAuth();
  const me = session?.user.id ?? null;
  const { plan, loading, error, ready, reload } = usePlan(orgId);
  const { items: agents, reload: reloadAgents } = useAgents(orgId);
  const { members, reload: reloadMembers } = useMembers(orgId);
  const now = useAgentsNow(orgId);
  const today = todayIso();
  const [wanted, setWanted] = useState<string | null>(null);
  const [tab, setTab] = useState<PlanState>('todo');
  const filter = stripFilter(plan, wanted);
  const main = agents.find((a) => a.isMain) ?? null;
  const mainGhost: GhostId = main && isGhostId(main.ghost) ? main.ghost : 'secretaria';
  const mainName = main?.name ?? MAIN_AGENT_NAME;

  // Back from a task, a proposal or a milestone: show what changed there.
  useFocusEffect(
    useCallback(() => {
      void reload();
      void reloadAgents();
      void reloadMembers();
    }, [reload, reloadAgents, reloadMembers]),
  );

  const strip = useMemo(() => planStrip(plan, today), [plan, today]);
  const focus = useMemo(() => milestoneFocus(plan, filter, today), [plan, filter, today]);
  const columns = useMemo(() => planColumns(plan.tasks, filter), [plan.tasks, filter]);
  const counts = useMemo(() => planCounts(plan.tasks, filter), [plan.tasks, filter]);
  const proposals = useMemo(() => proposalsUnder(plan, filter), [plan, filter]);
  const proposalCount = proposals.tasks.length + proposals.milestones.length;
  const proposalsOrigin = useMemo(() => {
    const groups = proposalGroups({ milestones: proposals.milestones, tasks: proposals.tasks }, today);
    return groups.length === 1 ? groups[0]!.line : null;
  }, [proposals, today]);
  const titleOf = useMemo(() => new Map(plan.milestones.map((m) => [m.id, m.title])), [plan.milestones]);

  if (loading && !ready) return <Loading />;
  // A plan that couldn't be read is not an empty one: never the first day on a failed read.
  if (error && isFirstDay(plan))
    return (
      <Notice
        icon={WarningCircle}
        title="No hemos podido cargar el plan"
        body={error}
        action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />}
      />
    );

  const space = desktop ? null : <SpaceButton />;
  const newTask = () => router.push(filter ? { pathname: '/plan/nueva', params: { hito: filter } } : '/plan/nueva');

  if (isFirstDay(plan))
    return <FirstDay top={top} bottom={bottom} desktop={desktop} space={space} mainId={main?.id ?? null} mainName={mainName} ghost={mainGhost} orgId={orgId} kind={active?.kind ?? null} />;

  const card = (t: PlanTask, compact?: boolean) => (
    <TaskCard
      key={t.id}
      task={t}
      owner={ownerLook(t.owner, agents, members)}
      milestone={filter === null ? (t.milestone ? (titleOf.get(t.milestone) ?? 'Sin hito') : 'Sin hito') : null}
      signal={taskSignal(t, now, today)}
      compact={compact}
    />
  );
  const proposalsCard = (compact?: boolean) =>
    proposalCount ? <ProposalsCard tasks={proposals.tasks} milestones={proposals.milestones} origin={proposalsOrigin} ghost={mainGhost} compact={compact} /> : null;
  const loadError = error ? <ErrorText>{`No hemos podido actualizar el plan: ${error}`}</ErrorText> : null;
  const refresh = <RefreshControl refreshing={false} onRefresh={() => void reload()} />;

  if (desktop)
    return (
      <ScrollView testID="plan-board" className="flex-1 bg-surface" contentContainerStyle={{ paddingHorizontal: 32, paddingTop: 16 + top, paddingBottom: 40, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center', gap: 20 }}>
        <ScreenTitle right={<Button testID="plan-new" label="Nueva tarea" size="small" onPress={newTask} />}>Plan</ScreenTitle>
        {loadError}
        <MilestoneStrip items={strip} value={filter} onChange={setWanted} wrap />
        {focus ? <FocusLine focus={focus} ghost={mainGhost} mainName={mainName} wide /> : null}
        <View className="flex-row items-start gap-3.5">
          {STATE_TABS.map(({ state, label }) => (
            <View key={state} testID={`plan-column-${state}`} className="min-w-0 flex-1 gap-2 rounded-[18px] bg-sunk p-3">
              <Text accessibilityRole="header" className="mx-1 mb-1 mt-0.5 text-[14px] font-semibold text-ink">
                {label} <Text className="font-normal text-muted">{counts[state]}</Text>
              </Text>
              {state === 'todo' ? proposalsCard(true) : null}
              {columns[state].map((t) => card(t, true))}
              {columns[state].length === 0 && !(state === 'todo' && proposalCount) ? <Text className="mx-1 py-2 text-footnote text-muted">{EMPTY_COLUMN[state]}</Text> : null}
            </View>
          ))}
        </View>
      </ScrollView>
    );

  const shown = columns[tab];
  return (
    <ScrollView testID="plan-board" className="flex-1 bg-surface" contentContainerStyle={{ paddingTop: 12 + top, paddingBottom: 24 + bottom }} contentInsetAdjustmentBehavior="never" refreshControl={refresh}>
      <View className="px-5">
        <ScreenTitle
          right={
            <View className="flex-row items-center gap-3">
              <Pressable testID="plan-new" accessibilityRole="button" accessibilityLabel="Nueva tarea" onPress={newTask} className="h-11 w-11 items-center justify-center rounded-full bg-accent active:opacity-70">
                <Icon icon={Plus} size={20} color={c.onAccent} weight="bold" />
              </Pressable>
              {space}
            </View>
          }
        >
          Plan
        </ScreenTitle>
        {loadError}
      </View>
      <View className="mt-2">
        <MilestoneStrip items={strip} value={filter} onChange={setWanted} />
      </View>
      {focus ? (
        <View className="mt-4 px-5">
          <FocusLine focus={focus} ghost={mainGhost} mainName={mainName} />
        </View>
      ) : null}
      <View className="mt-4 px-5">
        <Segmented
          stretch
          label="Estado"
          value={tab}
          onChange={setTab}
          options={STATE_TABS.map(({ state, label }) => {
            const dot = state === 'todo' && proposalCount > 0;
            return {
              value: state,
              label,
              count: counts[state],
              dot,
              testID: `plan-tab-${state}`,
              accessibilityLabel: `${label}, ${counts[state]}${dot ? ', hay propuestas' : ''}`,
            };
          })}
        />
      </View>
      <View className="mt-3 gap-2.5 px-5">
        {tab === 'todo' ? proposalsCard() : null}
        {shown.map((t) => card(t))}
        {shown.length === 0 && !(tab === 'todo' && proposalCount) ? <Text className="mt-6 text-center text-[14px] text-muted">{EMPTY_COLUMN[tab]}</Text> : null}
      </View>
    </ScrollView>
  );
}

/** A milestone, picked: when it should be done, how far it is, a bar, and Dirección's line on it when she wrote one. */
function FocusLine({ focus, ghost, mainName, wide }: { focus: MilestoneFocus; ghost: GhostId; mainName: string; wide?: boolean }) {
  const c = usePalette();
  const edit = (
    <Pressable
      testID="plan-milestone-edit"
      accessibilityRole="button"
      accessibilityLabel={`Editar el hito ${focus.milestone.title}`}
      onPress={() => router.push({ pathname: '/plan/hito', params: { id: focus.milestone.id } })}
      hitSlop={8}
      className="h-11 w-11 items-center justify-center rounded-full active:bg-sunk hover:bg-sunk"
    >
      <Icon icon={PencilSimple} size={18} color={c.muted} />
    </Pressable>
  );
  const bar = (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-1.5 rounded-full bg-line" style={wide ? { flexGrow: 1, flexBasis: 200 } : undefined}>
      <View className="h-1.5 rounded-full bg-ink" style={{ width: `${Math.round(focus.part * 100)}%` }} />
    </View>
  );
  const note = focus.note ? (
    <View testID="plan-milestone-note" className={`flex-row items-center gap-2.5 bg-card ${wide ? 'rounded-2xl py-1.5 pl-1.5 pr-3' : 'rounded-[14px] px-3 py-2.5'}`}>
      <Image source={GHOSTS[ghost].picture} style={{ width: wide ? 22 : 28, height: wide ? 22 : 28 }} resizeMode="contain" accessibilityLabel={mainName} />
      <Text className="shrink text-footnote text-ink">{focus.note}</Text>
    </View>
  ) : null;
  if (wide)
    return (
      <View testID="plan-focus" className="flex-row flex-wrap items-center gap-4">
        <Text className="text-[14px] text-muted">{focus.when}</Text>
        {bar}
        <Text className="text-[14px] font-semibold text-ink">{focus.count}</Text>
        {edit}
        {note}
      </View>
    );
  return (
    <View testID="plan-focus" className="gap-2.5">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="shrink text-footnote text-muted">{focus.when}</Text>
        <View className="flex-row items-center">
          <Text className="text-footnote font-semibold text-ink">{focus.count}</Text>
          <View className="-my-3 -mr-3 ml-1">{edit}</View>
        </View>
      </View>
      {bar}
      {note}
    </View>
  );
}

/**
 * The first day (roadmap.md, design 8): what the tab is for, and three ways to start it. Telling Dirección comes
 * first: her chat opens, for a voice note or a message, and what she makes of it comes back here to review.
 */
function FirstDay({
  top,
  bottom,
  desktop,
  space,
  mainId,
  mainName,
  ghost,
  orgId,
  kind,
}: {
  top: number;
  bottom: number;
  desktop: boolean;
  space: ReactNode;
  mainId: string | null;
  mainName: string;
  ghost: GhostId;
  orgId: string | null;
  kind: OrganizationKind | null;
}) {
  const c = usePalette();
  const words = spaceLook(kind).plan;
  const { levels, ready } = useMyLevels(orgId);
  const { threads } = useThreads(orgId);
  const hasGeneral = threads.some((t) => t.kind === 'general');
  const canTell = !!mainId && levels[mainId] === 'talk';
  // Whether «Cuéntaselo» is there depends on the person's levels: wait for them rather than move the page.
  if (!ready) return <Loading />;
  return (
    <ScrollView
      testID="plan-first-day"
      className="flex-1 bg-surface"
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: (desktop ? 16 : 12) + top, paddingBottom: 24 + bottom, maxWidth: 520, width: '100%', alignSelf: 'center' }}
      contentInsetAdjustmentBehavior="never"
    >
      <ScreenTitle right={space}>Plan</ScreenTitle>
      <View className="mt-8 items-center gap-3.5">
        <Image source={GHOSTS[ghost].picture} style={{ width: 132, height: 132 }} resizeMode="contain" accessibilityLabel={mainName} />
        <Text accessibilityRole="header" className="max-w-[300px] text-center font-display text-title2 text-ink">
          {words.title}
        </Text>
        <Text className="max-w-[320px] text-center text-[15px] leading-[22px] text-muted">{words.body}</Text>
      </View>
      <View className="mt-7 gap-2.5">
        {canTell ? (
          <>
            <Button testID="plan-tell" label={`Cuéntaselo a ${mainName}`} icon={Microphone} onPress={() => router.push(`/chat/${mainId}`)} />
            <Text className="mx-3 text-center text-footnote text-muted">{`Un audio o un mensaje con lo que queréis hacer estos meses. ${mainName} te propone el plan aquí antes de guardarlo.`}</Text>
          </>
        ) : null}
        <View className="mt-1.5 flex-row gap-2">
          <View className="flex-1">
            <Button testID="plan-trello" label="Traer de Trello" variant="secondary" onPress={() => router.push('/plan/trello')} />
          </View>
          <View className="flex-1">
            <Button testID="plan-first-milestone" label="Escribir un hito" variant="secondary" onPress={() => router.push('/plan/hito')} />
          </View>
        </View>
      </View>
      {hasGeneral ? (
        <View className="mt-6 flex-row items-start gap-3 rounded-2xl bg-card p-3.5">
          <View className="h-9 w-9 items-center justify-center rounded-full bg-sunk">
            <Icon icon={ChatCircleDots} size={18} color={c.ink} />
          </View>
          <Text className="flex-1 text-[14px] leading-5 text-ink">
            {'Y cuando habléis de planes en '}
            <Text className="font-semibold">General</Text>
            {`, ${mainName} te propondrá aquí las tareas que salgan.`}
          </Text>
        </View>
      ) : null}
      <View className="mt-4 flex-row justify-center">
        <Button testID="plan-first-task" label="O escribe una tarea suelta" variant="plain" size="small" onPress={() => router.push('/plan/nueva')} />
      </View>
    </ScrollView>
  );
}
