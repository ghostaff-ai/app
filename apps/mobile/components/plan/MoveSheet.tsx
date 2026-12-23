import type { PlanMilestone, PlanState, PlanTask } from '@ghostaff/shared';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { CaretLeft, CaretRight, Check, Flag, Icon, LockSimple } from '@/components/icons';
import { selection } from '@/lib/haptics';
import { STATE_TABS } from '@/lib/plan';
import { type MoveTarget, stateLock } from '@/lib/planBoard';
import { useColorVars, usePalette } from '@/lib/theme';
import { MilestoneChoices } from './fields';
import { StateIcon } from './StateIcon';

// «Mover» (plan-tab-v2.md, «On a phone»): a task's title, its three states with the one it is in ticked, and
// «Cambiar de hito» with the milestone it is in now, which opens the milestones to pick one. A sheet from the
// bottom on a phone; on a desktop a dialog, the «Mover a…» of a card for the keyboard. A card the person can't
// move says why instead; one whose state the code moves says that in place of the states.

export function MoveSheet({
  task,
  milestones,
  lock,
  today,
  desktop,
  onMove,
  onClose,
}: {
  task: PlanTask | null;
  /** The milestones it can go to: the strip's. */
  milestones: readonly PlanMilestone[];
  /** Why this person can't move it; null when they can. */
  lock: string | null;
  today: string;
  desktop: boolean;
  onMove: (task: PlanTask, target: MoveTarget) => void;
  onClose: () => void;
}) {
  const c = usePalette();
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  const [picking, setPicking] = useState(false);
  useEffect(() => setPicking(false), [task?.id]);

  const pick = (target: MoveTarget) => {
    if (task) onMove(task, target);
    onClose();
  };
  const current = task?.milestone ? milestones.find((m) => m.id === task.milestone) : undefined;
  const codeLock = task ? stateLock(task) : null;

  let body = null;
  if (task && lock) body = <LockLine testID="plan-move-locked" reason={lock} />;
  else if (task && picking)
    body = (
      <ScrollView style={{ maxHeight: 360 }}>
        <MilestoneChoices milestones={milestones} value={task.milestone} today={today} onChange={(milestone) => pick({ milestone })} />
      </ScrollView>
    );
  else if (task)
    body = (
      <>
        {codeLock ? (
          <LockLine testID="plan-move-code" reason={codeLock} />
        ) : (
          <View accessibilityRole="radiogroup" accessibilityLabel="Estado">
            {STATE_TABS.map(({ state, label }) => (
              <StateRow key={state} state={state} label={label} on={task.state === state} onPress={() => pick({ state })} />
            ))}
          </View>
        )}
        <View className="mx-2 my-1.5 h-px bg-line" />
        <Pressable
          testID="plan-move-milestone"
          accessibilityRole="button"
          accessibilityLabel={`Cambiar de hito, ahora ${current?.title ?? 'Sin hito'}`}
          onPress={() => setPicking(true)}
          className="min-h-[52px] flex-row items-center gap-3 rounded-xl px-2 active:bg-sunk hover:bg-sunk"
        >
          <Icon icon={Flag} size={20} color={c.ink} />
          <Text className="flex-1 text-base text-ink">Cambiar de hito</Text>
          <Text className="max-w-[45%] text-[14px] text-muted" numberOfLines={1}>
            {current?.title ?? 'Sin hito'}
          </Text>
          <Icon icon={CaretRight} size={14} color={c.muted} weight="bold" />
        </Pressable>
      </>
    );

  const head = (
    <View className="flex-row items-start gap-1 px-2 pb-2">
      {picking ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Volver" onPress={() => setPicking(false)} hitSlop={8} className="-ml-2 h-11 w-9 items-center justify-center">
          <Icon icon={CaretLeft} size={18} color={c.ink} />
        </Pressable>
      ) : null}
      <View className="min-w-0 flex-1 pt-0.5">
        <Text className="text-caption font-semibold text-muted">{picking ? 'Cambiar de hito' : 'Mover'}</Text>
        <Text accessibilityRole="header" className="text-base font-semibold text-ink" numberOfLines={3}>
          {task?.title}
        </Text>
      </View>
    </View>
  );

  return (
    <Modal visible={task !== null} transparent animationType={desktop ? 'fade' : 'slide'} onRequestClose={onClose}>
      <View style={themed} className={`flex-1 ${desktop ? 'items-center justify-center px-6' : 'justify-end'}`}>
        {/* Behind the sheet, not around it: a screen reader hides what is inside a button. */}
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onClose} className="absolute inset-0 bg-black/40" />
        <View
          testID="plan-move-sheet"
          accessibilityViewIsModal
          className={desktop ? 'rounded-2xl bg-card p-3' : 'self-center rounded-t-3xl bg-card px-4 pb-9 pt-2'}
          style={{ width: '100%', maxWidth: desktop ? 380 : 560 }}
        >
          {desktop ? null : <View className="mb-3 h-1.5 w-10 self-center rounded-full bg-line" />}
          {head}
          {body}
        </View>
      </View>
    </Modal>
  );
}

/** Why something here can't be moved. */
function LockLine({ testID, reason }: { testID: string; reason: string }) {
  const c = usePalette();
  return (
    <View testID={testID} className="flex-row items-start gap-3 px-2 py-3">
      <Icon icon={LockSimple} size={20} color={c.muted} />
      <Text className="flex-1 text-[15px] leading-[21px] text-ink">{reason}</Text>
    </View>
  );
}

function StateRow({ state, label, on, onPress }: { state: PlanState; label: string; on: boolean; onPress: () => void }) {
  const c = usePalette();
  return (
    <Pressable
      testID={`plan-move-state-${state}`}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => {
        selection();
        onPress();
      }}
      className={`min-h-[52px] flex-row items-center gap-3 rounded-xl px-2 active:bg-sunk hover:bg-sunk ${on ? 'bg-surface' : ''}`}
    >
      <StateIcon state={state} size={20} />
      <Text className={`flex-1 text-base text-ink ${on ? 'font-semibold' : ''}`}>{label}</Text>
      {on ? <Icon icon={Check} size={18} color={c.ink} weight="bold" /> : null}
    </Pressable>
  );
}
