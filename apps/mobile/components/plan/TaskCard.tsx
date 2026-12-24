import type { PlanTask } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Platform, Pressable, Text, View } from 'react-native';
import { Clock, DotsThree, Flag, GitBranch, Icon } from '@/components/icons';
import { type OwnerLook, SIGNAL_WORDS, STATE_ONE, type TaskSignal } from '@/lib/plan';
import { stateLock } from '@/lib/planBoard';
import { usePalette } from '@/lib/theme';
import { useDraggableCard } from './BoardDrag';
import { OwnerFace } from './OwnerFace';
import { StateIcon } from './StateIcon';

// A task reads the same everywhere (roadmap.md, design 4; plan-tab-v2.md, «A soberer card»): its title; its
// milestone when the board isn't filtered by one; who does it, face and name; on the right only what matters:
// «Trabajando» (violet, an agent at work on it), «Te espera» (orange, its agent has a decision open for you), its
// day in red with a clock once it has passed, where its code is («En develop»), or its day. A tap opens it (plan/tarea/[id]).
//
// And it moves (plan-tab-v2.md, «A — the board»). On a desktop it is dragged, and its «…» opens «Mover» for the
// keyboard; on a phone its state icon is the button, and a long press does the same. A card whose agent the
// person can't talk to doesn't drag: its «Mover» says why. One that mirrors a plan of the code carries the
// code's mark: it drags to a milestone, never to another state.

const open = (task: PlanTask) => router.push(`/plan/tarea/${encodeURIComponent(task.id)}`);

/** What the code's mark says to a screen reader, in the card's label. */
const codeWords = (task: PlanTask) => (task.source ? 'Se mueve con el código' : null);

/** The mark of a task that mirrors a plan of the code, before who does it. */
function CodeMark({ task }: { task: PlanTask }) {
  const c = usePalette();
  if (!task.source) return null;
  return (
    <View testID="plan-code-mark">
      <Icon icon={GitBranch} size={14} color={c.muted} />
    </View>
  );
}

/** What a card's right says to a screen reader. */
const signalWords = (signal: TaskSignal) =>
  !signal ? null : signal.kind === 'day' || signal.kind === 'phase' ? signal.text : signal.kind === 'late' ? `Vencida: ${signal.text}` : SIGNAL_WORDS[signal.kind];

interface CardProps {
  task: PlanTask;
  owner: OwnerLook | null;
  /** Its milestone's name, when the board isn't filtered by one. */
  milestone: string | null;
  signal: TaskSignal;
  /** Why the person can't move it; null when they can. */
  lock: string | null;
  /** Opens «Mover» for it. */
  onMove: () => void;
}

/** A card in a desktop column. `small` in a block of «Por hito», where the block already says the milestone. */
export function BoardCard({ task, owner, milestone, signal, lock, onMove, small }: CardProps & { small?: boolean }) {
  const c = usePalette();
  const drag = useDraggableCard(task, lock !== null);
  const done = task.state === 'done';
  const who = owner?.name ?? 'Sin asignar';
  return (
    <View ref={drag.ref} style={drag.dragging ? { opacity: 0.4 } : undefined}>
      <Pressable
        testID={`plan-task-${task.id}`}
        accessibilityRole="link"
        accessibilityLabel={[task.title, milestone, who, signalWords(signal), codeWords(task)].filter(Boolean).join('. ')}
        accessibilityHint={drag.draggable ? `Arrástrala ${stateLock(task) ? 'a un hito' : 'a otra columna o a un hito'} para moverla.` : undefined}
        onPress={() => {
          if (drag.opens()) open(task);
        }}
        {...(drag.draggable ? { onPointerDown: drag.onPointerDown } : {})}
        style={Platform.OS === 'web' && drag.draggable ? ({ cursor: 'grab', userSelect: 'none' } as object) : undefined}
        className={`rounded-xl border border-line bg-card hover:border-muted ${small ? 'gap-1.5 py-2 pl-2.5 pr-8' : 'gap-2 py-2.5 pl-3 pr-9'}`}
      >
        <Text className={`${small ? 'text-footnote' : 'text-[14px] leading-[19px]'} font-medium ${done ? 'text-muted line-through' : 'text-ink'}`}>{task.title}</Text>
        {milestone ? (
          <View className="h-[22px] max-w-full flex-row items-center gap-1 self-start rounded-md bg-surface px-2">
            <Icon icon={Flag} size={11} color={c.muted} weight="bold" />
            <Text className="shrink text-caption font-medium text-muted" numberOfLines={1}>
              {milestone}
            </Text>
          </View>
        ) : null}
        <View className="-mr-6 min-w-0 flex-row items-center gap-1.5">
          <CodeMark task={task} />
          {owner ? <OwnerFace look={owner} size={small ? 18 : 20} /> : null}
          <Text className="min-w-0 flex-1 text-caption text-muted" numberOfLines={1}>
            {who}
          </Text>
          {signal ? <Signal signal={signal} /> : null}
        </View>
      </Pressable>
      <Pressable
        testID={`plan-move-${task.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Mover «${task.title}»`}
        onPress={onMove}
        hitSlop={6}
        className={`absolute right-1 h-8 w-8 items-center justify-center rounded-lg active:bg-sunk hover:bg-sunk ${small ? 'top-0.5' : 'top-1'}`}
      >
        <Icon icon={DotsThree} size={18} color={c.muted} weight="bold" />
      </Pressable>
    </View>
  );
}

/** What follows the pointer while a card is dragged: its title and who does it, small, lifted off the board. */
export function DragCopy({ task, owner }: { task: PlanTask; owner: OwnerLook | null }) {
  return (
    <View className="gap-1.5 rounded-xl border border-line bg-card px-3 py-2.5" style={{ boxShadow: '0 12px 32px rgba(12,10,40,0.22)' }}>
      <Text className="text-footnote font-medium text-ink" numberOfLines={2}>
        {task.title}
      </Text>
      {owner ? (
        <View className="flex-row items-center gap-1.5">
          <OwnerFace look={owner} size={18} />
          <Text className="shrink text-caption text-muted" numberOfLines={1}>
            {owner.name}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** The state icon as the button that opens «Mover», on a phone. */
function MoveButton({ task, onMove, height }: { task: PlanTask; onMove: () => void; height: number }) {
  return (
    <Pressable
      testID={`plan-move-${task.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Mover «${task.title}», ahora ${STATE_ONE[task.state]}`}
      onPress={onMove}
      style={{ height }}
      className="w-11 items-center justify-center rounded-xl active:bg-sunk"
    >
      <StateIcon state={task.state} size={20} />
    </Pressable>
  );
}

/** A card in a phone's list: its state button on the left, then the card. */
export function ListCard({ task, owner, milestone, signal, onMove }: CardProps) {
  const done = task.state === 'done';
  const who = owner?.name ?? 'Sin asignar';
  const meta = milestone === null ? who : `${who} · ${milestone}`;
  return (
    <View className="flex-row items-start rounded-[14px] border border-line bg-card pb-3 pl-1 pr-3.5 pt-1.5">
      <MoveButton task={task} onMove={onMove} height={44} />
      <Pressable
        testID={`plan-task-${task.id}`}
        accessibilityRole="link"
        accessibilityLabel={[task.title, meta, signalWords(signal), codeWords(task)].filter(Boolean).join('. ')}
        accessibilityHint="Mantén pulsado para moverla."
        onPress={() => open(task)}
        onLongPress={onMove}
        className="min-w-0 flex-1 gap-1.5 pt-1.5 active:opacity-70"
      >
        <Text className={`text-[15px] font-medium leading-5 ${done ? 'text-muted line-through' : 'text-ink'}`}>{task.title}</Text>
        <View className="min-w-0 flex-row items-center gap-2">
          <CodeMark task={task} />
          {owner ? <OwnerFace look={owner} size={20} /> : null}
          <Text className="min-w-0 flex-1 text-footnote text-muted" numberOfLines={1}>
            {meta}
          </Text>
          {signal ? <Signal signal={signal} /> : null}
        </View>
      </Pressable>
    </View>
  );
}

/** A row of a milestone's list in «Por hito» on a phone: state button, title, who. */
export function TaskRow({ task, owner, onMove, first }: { task: PlanTask; owner: OwnerLook | null; onMove: () => void; first: boolean }) {
  const done = task.state === 'done';
  return (
    <View className={`flex-row items-center pr-3.5 ${first ? '' : 'border-t border-line'}`}>
      <MoveButton task={task} onMove={onMove} height={48} />
      <Pressable
        testID={`plan-task-${task.id}`}
        accessibilityRole="link"
        accessibilityLabel={[task.title, owner?.name ?? 'Sin asignar', codeWords(task)].filter(Boolean).join('. ')}
        accessibilityHint="Mantén pulsado para moverla."
        onPress={() => open(task)}
        onLongPress={onMove}
        className="min-h-12 min-w-0 flex-1 flex-row items-center gap-2 active:opacity-70"
      >
        <Text className={`min-w-0 flex-1 text-[14px] ${done ? 'text-muted line-through' : 'text-ink'}`} numberOfLines={1}>
          {task.title}
        </Text>
        <CodeMark task={task} />
        {owner ? <OwnerFace look={owner} size={20} /> : null}
      </Pressable>
    </View>
  );
}

/** The right of a task's row: a dot and a word for an agent; else the phase or the day, muted, a passed day in red with a clock. */
export function Signal({ signal, large }: { signal: NonNullable<TaskSignal>; large?: boolean }) {
  const c = usePalette();
  const size = large ? 'text-footnote' : 'text-caption';
  if (signal.kind === 'day' || signal.kind === 'phase') return <Text className={`${size} font-semibold text-muted`}>{signal.text}</Text>;
  if (signal.kind === 'late')
    return (
      <View testID="plan-signal-late" className="flex-row items-center gap-1">
        <Icon icon={Clock} size={large ? 14 : 12} color={c.late} weight="bold" />
        <Text className={`${size} font-semibold text-late`}>{signal.text}</Text>
      </View>
    );
  const waiting = signal.kind === 'waiting';
  return (
    <View testID={`plan-signal-${signal.kind}`} className="flex-row items-center gap-1.5">
      <View className={`h-1.5 w-1.5 rounded-full ${waiting ? 'bg-waiting' : 'bg-chat-accent'}`} />
      <Text className={`${size} font-semibold ${waiting ? 'text-waiting' : 'text-chat-accent'}`}>{SIGNAL_WORDS[signal.kind]}</Text>
    </View>
  );
}
