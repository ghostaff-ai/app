import { MAIN_AGENT_NAME, type OrganizationKind, planColumns, planCounts, type PlanState, type PlanTask, spaceLook, stripMilestones } from '@ghostaff/shared';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Image, Platform, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { ChatCircleDots, Icon, Kanban, Microphone, PencilSimple, Plus, Rows, WarningCircle } from '@/components/icons';
import { MilestoneLanes, MilestoneList, StateColumns } from '@/components/plan/Board';
import { BoardDrag } from '@/components/plan/BoardDrag';
import { MilestoneDialog } from '@/components/plan/MilestoneForm';
import { MilestoneStrip } from '@/components/plan/MilestoneStrip';
import { MoveBar } from '@/components/plan/MoveBar';
import { MoveSheet } from '@/components/plan/MoveSheet';
import { ProposalsCard } from '@/components/plan/ProposalsCard';
import { BoardCard, DragCopy, ListCard, TaskRow } from '@/components/plan/TaskCard';
import { SpaceButton } from '@/components/SpacesMenu';
import { Button, ErrorText, Loading, Notice, ScreenTitle, Segmented } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { todayIso } from '@/lib/format';
import { useAgents } from '@/lib/hooks/useAgents';
import { useMembers, useMyLevels, useThreads } from '@/lib/hooks/useChat';
import { useAgentsNow, usePlan, usePlanMoves } from '@/lib/hooks/usePlan';
import { usePlanBoardPrefs } from '@/lib/hooks/usePlanBoardPrefs';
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
import { moveLock, planLanes, planSummary, withMoves } from '@/lib/planBoard';
import { useTabBarSpace, useTabScreenTop } from '@/lib/tabs';
import { GHOSTS, type GhostId, isGhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// Plan, the third tab (docs/plans/ongoing/roadmap.md, «The design» and «Pull request 2»; plan-tab-v2.md, «A — the
// board»): the company's months ahead and what is being done now. Two views, kept on the device. «Por estado»: on
// top the strip of milestones, which is also the board's filter and ends with «Nuevo hito»; under it, when one is
// picked, its line (when, how far, Dirección's word on it); then the three states as a segmented control (three
// columns on a desktop), Dirección's proposals as one card at the top of «Por hacer», and the tasks. «Por hito»: a
// block per open milestone with its three states, then «Sin hito». A card moves by dragging on a desktop, or from
// its «Mover» sheet (a phone's state icon, a desktop card's «…»); every move says what it did, with «Deshacer».
// «+» writes a task (plan/nueva). With nothing in it yet, the first day: tell Dirección, bring Trello, or write a
// milestone. Everything here is read from the database; every change goes through the engine.

export default function PlanTab() {
  const top = useTabScreenTop();
  const bottom = useTabBarSpace();
  const desktop = useIsDesktop();
  const c = usePalette();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const { session } = useAuth();
  const me = session?.user.id ?? null;
  const { plan: read, loading, error, ready, reload } = usePlan(orgId);
  const { items: agents, reload: reloadAgents } = useAgents(orgId);
  const { members, reload: reloadMembers } = useMembers(orgId);
  const { levels, ready: levelsReady } = useMyLevels(orgId);
  const now = useAgentsNow(orgId);
  const today = todayIso();
  const board = usePlanBoardPrefs(me, orgId);
  const moves = usePlanMoves(orgId, read.milestones, today);
  // The plan as read, with the moves on their way already where they were dropped.
  const plan = useMemo(() => withMoves(read, moves.pending, today), [read, moves.pending, today]);
  const [wanted, setWanted] = useState<string | null>(null);
  const [tab, setTab] = useState<PlanState>('todo');
  const [moving, setMoving] = useState<string | null>(null);
  const [milestoneOpen, setMilestoneOpen] = useState<{ id: string | null } | null>(null);
  const filter = stripFilter(plan, wanted);
  const main = agents.find((a) => a.isMain) ?? null;
  const mainGhost: GhostId = main && isGhostId(main.ghost) ? main.ghost : 'secretaria';
  const mainName = main?.name ?? MAIN_AGENT_NAME;
  // Dragging is the web's, with a mouse: an iPad, also wide, moves a card from its «Mover» sheet.
  const drags = desktop && Platform.OS === 'web';

  // Back from a task, a proposal or a milestone: show what changed there.
  useFocusEffect(
    useCallback(() => {
      void reload();
      void reloadAgents();
      void reloadMembers();
    }, [reload, reloadAgents, reloadMembers]),
  );

  const strip = useMemo(() => planStrip(plan, today), [plan, today]);
  const open = useMemo(() => stripMilestones(plan.milestones), [plan.milestones]);
  const focus = useMemo(() => milestoneFocus(plan, filter, today), [plan, filter, today]);
  const columns = useMemo(() => planColumns(plan.tasks, filter), [plan.tasks, filter]);
  const counts = useMemo(() => planCounts(plan.tasks, filter), [plan.tasks, filter]);
  const lanes = useMemo(() => planLanes(plan, today), [plan, today]);
  const proposals = useMemo(() => proposalsUnder(plan, board.view === 'milestone' ? null : filter), [plan, filter, board.view]);
  const proposalCount = proposals.tasks.length + proposals.milestones.length;
  const proposalsOrigin = useMemo(() => {
    const groups = proposalGroups({ milestones: proposals.milestones, tasks: proposals.tasks }, today);
    return groups.length === 1 ? groups[0]!.line : null;
  }, [proposals, today]);
  const titleOf = useMemo(() => new Map(plan.milestones.map((m) => [m.id, m.title])), [plan.milestones]);
  // Until the person's levels are read, the engine is the only judge of a move.
  const lockOf = useCallback((t: PlanTask) => (levelsReady ? moveLock(t, agents, levels) : null), [levelsReady, agents, levels]);
  const movingTask = moving ? (plan.tasks.find((t) => t.id === moving) ?? null) : null;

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
  const newTask = () => router.push(filter && board.view === 'state' ? { pathname: '/plan/nueva', params: { hito: filter } } : '/plan/nueva');
  // A milestone's form: a dialog over the board on a desktop, a page over the tab on a phone.
  const milestoneForm = (id: string | null) => (desktop ? setMilestoneOpen({ id }) : router.push(id ? { pathname: '/plan/hito', params: { id } } : '/plan/hito'));

  if (isFirstDay(plan))
    return <FirstDay top={top} bottom={bottom} desktop={desktop} space={space} mainId={main?.id ?? null} mainName={mainName} ghost={mainGhost} orgId={orgId} kind={active?.kind ?? null} />;

  const look = (t: PlanTask) => ({
    task: t,
    owner: ownerLook(t.owner, agents, members),
    signal: taskSignal(t, now, today),
    lock: lockOf(t),
    onMove: () => setMoving(t.id),
  });
  const milestoneOf = (t: PlanTask) => (filter === null ? (t.milestone ? (titleOf.get(t.milestone) ?? 'Sin hito') : 'Sin hito') : null);
  const proposalsCard = (compact?: boolean) =>
    proposalCount ? <ProposalsCard tasks={proposals.tasks} milestones={proposals.milestones} origin={proposalsOrigin} ghost={mainGhost} compact={compact} /> : null;
  const loadError = error ? <ErrorText>{`No hemos podido actualizar el plan: ${error}`}</ErrorText> : null;
  const refresh = <RefreshControl refreshing={false} onRefresh={() => void reload()} />;
  const sheets = (
    <>
      <MoveSheet task={movingTask} milestones={open} lock={movingTask ? lockOf(movingTask) : null} today={today} desktop={desktop} onMove={moves.move} onClose={() => setMoving(null)} />
      {desktop ? <MilestoneDialog open={milestoneOpen} onClose={() => setMilestoneOpen(null)} /> : null}
    </>
  );

  if (desktop) {
    // A desktop card names its milestone as a tag, and only when it has one.
    const tagOf = (t: PlanTask) => (filter === null && t.milestone ? (titleOf.get(t.milestone) ?? null) : null);
    const card = (t: PlanTask) => <BoardCard key={t.id} {...look(t)} milestone={tagOf(t)} />;
    const laneCard = (t: PlanTask) => <BoardCard key={t.id} {...look(t)} milestone={null} small />;
    return (
      <BoardDrag enabled={drags} onDrop={moves.move} ghost={(t) => <DragCopy task={t} owner={ownerLook(t.owner, agents, members)} />}>
        <ScrollView testID="plan-board" className="flex-1 bg-surface" contentContainerStyle={{ paddingHorizontal: 32, paddingTop: 16 + top, paddingBottom: 96, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center', gap: 20 }}>
          <ScreenTitle
            subtitle={planSummary(plan)}
            right={
              <View className="flex-row items-center gap-2.5">
                <Segmented
                  label="Vista"
                  value={board.view}
                  onChange={board.setView}
                  options={[
                    { value: 'state', label: 'Por estado', testID: 'plan-view-state' },
                    { value: 'milestone', label: 'Por hito', testID: 'plan-view-milestone' },
                  ]}
                />
                <Button testID="plan-new-milestone" label="Nuevo hito" icon={Plus} variant="secondary" size="small" onPress={() => milestoneForm(null)} />
                <Button testID="plan-new" label="Nueva tarea" icon={Plus} size="small" onPress={newTask} />
              </View>
            }
          >
            Plan
          </ScreenTitle>
          {loadError}
          {board.view === 'state' ? (
            <>
              <MilestoneStrip items={strip} value={filter} onChange={setWanted} onNew={() => milestoneForm(null)} wrap />
              {focus ? <FocusLine focus={focus} ghost={mainGhost} mainName={mainName} onEdit={() => milestoneForm(focus.milestone.id)} wide /> : null}
              <StateColumns columns={columns} counts={counts} top={proposalsCard(true)} empty={EMPTY_COLUMN} card={card} />
            </>
          ) : (
            <>
              {proposalCount ? <View style={{ maxWidth: 420 }}>{proposalsCard(true)}</View> : null}
              <MilestoneLanes lanes={lanes} folded={board.folded} onFold={board.toggleFold} card={laneCard} ghost={mainGhost} mainName={mainName} />
            </>
          )}
        </ScrollView>
        <MoveBar notice={moves.notice} bottom={24} desktop onDismiss={moves.dismiss} />
        {sheets}
      </BoardDrag>
    );
  }

  const shown = columns[tab];
  const byMilestone = board.view === 'milestone';
  return (
    <View className="flex-1 bg-surface">
      <ScrollView testID="plan-board" className="flex-1" contentContainerStyle={{ paddingTop: 12 + top, paddingBottom: 24 + bottom }} contentInsetAdjustmentBehavior="never" refreshControl={refresh}>
        <View className="px-5">
          <ScreenTitle
            right={
              <View className="flex-row items-center gap-2">
                <Pressable
                  testID="plan-view"
                  accessibilityRole="button"
                  accessibilityLabel={byMilestone ? 'Ver por estado' : 'Ver por hito'}
                  onPress={() => board.setView(byMilestone ? 'state' : 'milestone')}
                  className="h-11 w-11 items-center justify-center rounded-full border border-line bg-card active:opacity-70"
                >
                  <Icon icon={byMilestone ? Kanban : Rows} size={20} color={c.ink} />
                </Pressable>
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
        {byMilestone ? (
          <View className="mt-2 gap-4 px-5">
            {proposalsCard()}
            <MilestoneList lanes={lanes} row={(t, first) => <TaskRow key={t.id} task={t} owner={ownerLook(t.owner, agents, members)} onMove={() => setMoving(t.id)} first={first} />} onNew={() => milestoneForm(null)} />
          </View>
        ) : (
          <>
            <View className="mt-2">
              <MilestoneStrip items={strip} value={filter} onChange={setWanted} onNew={() => milestoneForm(null)} />
            </View>
            {focus ? (
              <View className="mt-4 px-5">
                <FocusLine focus={focus} ghost={mainGhost} mainName={mainName} onEdit={() => milestoneForm(focus.milestone.id)} />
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
            <View className="mt-3 gap-2 px-5">
              {tab === 'todo' ? proposalsCard() : null}
              {shown.map((t) => (
                <ListCard key={t.id} {...look(t)} milestone={milestoneOf(t)} />
              ))}
              {shown.length === 0 && !(tab === 'todo' && proposalCount) ? <Text className="mt-6 text-center text-[14px] text-muted">{EMPTY_COLUMN[tab]}</Text> : null}
              {shown.length ? <Text className="mt-1 text-center text-caption text-muted">Toca el círculo o mantén pulsada una tarea para moverla.</Text> : null}
            </View>
          </>
        )}
      </ScrollView>
      <MoveBar notice={moves.notice} bottom={bottom} desktop={false} onDismiss={moves.dismiss} />
      {sheets}
    </View>
  );
}

/** A milestone, picked: when it should be done, how far it is, a bar, and Dirección's line on it when she wrote one. */
function FocusLine({ focus, ghost, mainName, onEdit, wide }: { focus: MilestoneFocus; ghost: GhostId; mainName: string; onEdit: () => void; wide?: boolean }) {
  const c = usePalette();
  const edit = (
    <Pressable
      testID="plan-milestone-edit"
      accessibilityRole="button"
      accessibilityLabel={`Editar el hito ${focus.milestone.title}`}
      onPress={onEdit}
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
