import type { PlanState, PlanTask } from '@ghostaff/shared';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CaretDown, CaretRight, Icon, Plus } from '@/components/icons';
import { STATE_TABS } from '@/lib/plan';
import type { MoveTarget, PlanLane } from '@/lib/planBoard';
import type { GhostLook } from '@/lib/team';
import { usePalette } from '@/lib/theme';
import { useDropZone } from './BoardDrag';
import { ProgressRing } from './ProgressRing';
import { StateIcon } from './StateIcon';
import { AgentFace } from '@/components/ghost/AgentFace';

// The board's two views (plan-tab-v2.md, «A — the board»). «Por estado» on a desktop: the three states as
// columns a card is dragged between. «Por hito»: a block per open milestone, then «Sin hito», each with its
// three states, where a dropped card takes both the column's state and the block's milestone; a block folds.
// On a phone «Por hito» is a list per milestone. The cards themselves come from the tab (TaskCard.tsx).

/** The place a card is dropped on: a dashed outline while one is over it. */
function DropArea({ id, target, className, children }: { id: string; target: MoveTarget; className: string; children: ReactNode }) {
  const zone = useDropZone(id, target);
  return (
    <View ref={zone.ref} testID={`plan-drop-${id}`} className={`border-2 ${zone.over ? 'border-dashed border-ink bg-line' : 'border-transparent'} ${className}`}>
      {children}
    </View>
  );
}

function StateHead({ state, label, count }: { state: PlanState; label: string; count?: number }) {
  return (
    <View className="h-7 flex-row items-center gap-2 px-1">
      <StateIcon state={state} />
      <Text accessibilityRole="header" className="text-[14px] font-semibold text-ink">
        {label}
      </Text>
      {count !== undefined ? <Text className="text-footnote font-medium text-muted">{count}</Text> : null}
    </View>
  );
}

/** «Por estado» on a desktop: three columns, each a place to drop a card. «Por hacer» starts with the proposals. */
export function StateColumns({
  columns,
  counts,
  top,
  empty,
  card,
}: {
  columns: Record<PlanState, PlanTask[]>;
  counts: Record<PlanState, number>;
  /** What goes first in «Por hacer»: Dirección's proposals. */
  top: ReactNode;
  empty: Record<PlanState, string>;
  card: (t: PlanTask) => ReactNode;
}) {
  return (
    <View accessibilityLabel="Tareas por estado" className="flex-row items-start gap-3.5">
      {STATE_TABS.map(({ state, label }) => (
        <View key={state} testID={`plan-column-${state}`} className="min-w-0 flex-1 gap-2">
          <StateHead state={state} label={label} count={counts[state]} />
          <DropArea id={`col:${state}`} target={{ state }} className="min-h-[120px] gap-2 rounded-[14px] bg-sunk p-1.5">
            {state === 'todo' ? top : null}
            {columns[state].map(card)}
            {columns[state].length === 0 && !(state === 'todo' && top) ? <Text className="px-1 py-2 text-footnote text-muted">{empty[state]}</Text> : null}
          </DropArea>
        </View>
      ))}
    </View>
  );
}

/** Dirección's line on a milestone, beside her ghost. */
function Note({ note, look, mainName }: { note: string; look: GhostLook; mainName: string }) {
  return (
    <View className="max-w-full flex-row items-center gap-1.5 rounded-full bg-mine py-0.5 pl-1 pr-2.5">
      <AgentFace ghost={look.ghost} appearance={look.appearance} size={18} accessibilityLabel={mainName} />
      <Text className="shrink text-caption text-ink">{note}</Text>
    </View>
  );
}

/** «Por hito» on a desktop: a block per milestone, each foldable, with its three states to drop on. */
export function MilestoneLanes({
  lanes,
  folded,
  onFold,
  card,
  look,
  mainName,
}: {
  lanes: readonly PlanLane[];
  folded: readonly string[];
  onFold: (key: string) => void;
  card: (t: PlanTask) => ReactNode;
  look: GhostLook;
  mainName: string;
}) {
  return (
    <View accessibilityLabel="Tareas por hito" className="gap-3">
      <View className="flex-row gap-2.5 px-[18px]">
        {STATE_TABS.map(({ state, label }) => (
          <View key={state} className="flex-1">
            <StateHead state={state} label={label} />
          </View>
        ))}
      </View>
      {lanes.map((lane) => (
        <Lane key={lane.key} lane={lane} open={!folded.includes(lane.key)} onFold={() => onFold(lane.key)} card={card} look={look} mainName={mainName} />
      ))}
    </View>
  );
}

function Lane({ lane, open, onFold, card, look, mainName }: { lane: PlanLane; open: boolean; onFold: () => void; card: (t: PlanTask) => ReactNode; look: GhostLook; mainName: string }) {
  const c = usePalette();
  // The whole block takes a card to its milestone; its columns, to their state too.
  const zone = useDropZone(`lane:${lane.key}`, { milestone: lane.id });
  return (
    <View
      ref={zone.ref}
      testID={`plan-lane-${lane.key}`}
      className={`gap-3 rounded-2xl border bg-card px-4 pb-4 pt-3 ${zone.over ? 'border-dashed border-ink' : 'border-line'}`}
    >
      <View className="flex-row flex-wrap items-center gap-2.5">
        <Pressable
          testID={`plan-lane-fold-${lane.key}`}
          accessibilityRole="button"
          accessibilityLabel={`${open ? 'Plegar' : 'Desplegar'} ${lane.title}`}
          accessibilityState={{ expanded: open }}
          onPress={onFold}
          className="-ml-1.5 h-8 w-8 items-center justify-center rounded-lg active:bg-sunk hover:bg-sunk"
        >
          <Icon icon={open ? CaretDown : CaretRight} size={14} color={c.ink} weight="bold" />
        </Pressable>
        {lane.progress ? <ProgressRing done={lane.progress.done} total={lane.progress.total} size={24} /> : null}
        <Text accessibilityRole="header" className="text-[15px] font-semibold leading-5 text-ink">
          {lane.title}
        </Text>
        {lane.when ? <Text className="text-footnote text-muted">{lane.when}</Text> : null}
        {lane.note ? <Note note={lane.note} look={look} mainName={mainName} /> : null}
        <Text className="ml-auto text-footnote font-semibold text-ink">{lane.count}</Text>
      </View>
      {open ? (
        <View className="flex-row items-start gap-2.5">
          {STATE_TABS.map(({ state, label }) => (
            <View key={state} accessibilityLabel={`${lane.title}, ${label}`} className="min-w-0 flex-1">
              <DropArea id={`lane:${lane.key}:${state}`} target={{ state, milestone: lane.id }} className="min-h-14 gap-1.5 rounded-xl bg-surface p-1">
                {lane.columns[state].map(card)}
              </DropArea>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** «Por hito» on a phone: a list per milestone, what is in progress first. An empty «Sin hito» isn't shown. */
export function MilestoneList({ lanes, row, onNew }: { lanes: readonly PlanLane[]; row: (t: PlanTask, first: boolean) => ReactNode; onNew: () => void }) {
  const c = usePalette();
  return (
    <View className="gap-[18px]">
      {lanes.map((lane) => {
        const tasks = [...lane.columns.doing, ...lane.columns.todo, ...lane.columns.done];
        if (lane.id === null && tasks.length === 0) return null;
        return (
          <View key={lane.key} testID={`plan-lane-${lane.key}`} className="gap-2">
            <View className="flex-row items-center gap-2.5 px-1">
              {lane.progress ? <ProgressRing done={lane.progress.done} total={lane.progress.total} size={24} /> : null}
              <View className="min-w-0 flex-1">
                <Text accessibilityRole="header" className="text-[15px] font-semibold leading-5 text-ink">
                  {lane.title}
                </Text>
                {lane.when ? <Text className="text-caption text-muted">{lane.when}</Text> : null}
              </View>
              <Text className="text-footnote font-semibold text-ink">{lane.progress ? `${lane.progress.done} de ${lane.progress.total}` : lane.count}</Text>
            </View>
            <View className="overflow-hidden rounded-[14px] border border-line bg-card">
              {tasks.length ? tasks.map((t, i) => row(t, i === 0)) : <Text className="px-4 py-3.5 text-footnote text-muted">Aún no tiene tareas.</Text>}
            </View>
          </View>
        );
      })}
      <Pressable
        testID="plan-lanes-new"
        accessibilityRole="button"
        onPress={onNew}
        className="min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] border-2 border-dashed border-line active:opacity-70"
      >
        <Icon icon={Plus} size={16} color={c.muted} weight="bold" />
        <Text className="text-footnote font-semibold text-muted">Nuevo hito</Text>
      </Pressable>
    </View>
  );
}
