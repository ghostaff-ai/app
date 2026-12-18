import type { PlanTask } from '@ghostaff/shared';
import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { type OwnerLook, SIGNAL_WORDS, type TaskSignal } from '@/lib/plan';
import { OwnerFace } from './OwnerFace';

// A task reads the same everywhere (roadmap.md, design 4): its title; who does it (a face or a ghost), and
// its milestone when the board isn't filtered by one; on the right only what matters: «Trabajando» (violet,
// an agent at work on it), «Te espera» (orange, its agent has a decision open for you) or its day. A tap
// opens it (plan/tarea/[id]).

export function TaskCard({ task, owner, milestone, signal, compact }: { task: PlanTask; owner: OwnerLook | null; milestone: string | null; signal: TaskSignal; compact?: boolean }) {
  const done = task.state === 'done';
  const who = owner?.name ?? 'Sin asignar';
  const meta = milestone === null ? who : `${who} · ${milestone}`;
  const right = signal ? (signal.kind === 'day' ? signal.text : SIGNAL_WORDS[signal.kind]) : null;
  return (
    <Link href={`/plan/tarea/${encodeURIComponent(task.id)}`} asChild>
      <Pressable
        testID={`plan-task-${task.id}`}
        accessibilityRole="link"
        accessibilityLabel={[task.title, meta, right].filter(Boolean).join('. ')}
        className={`gap-2 rounded-2xl bg-card active:opacity-80 hover:opacity-90 ${compact ? 'p-3' : 'p-3.5'}`}
      >
        <Text className={`${compact ? 'text-[14px] leading-[19px]' : 'text-[15px] leading-5'} font-medium ${done ? 'text-muted line-through' : 'text-ink'}`}>{task.title}</Text>
        <View className="min-w-0 flex-row items-center gap-2">
          {owner ? <OwnerFace look={owner} size={compact ? 22 : 24} /> : null}
          <Text className="min-w-0 flex-1 text-footnote text-muted" numberOfLines={1}>
            {meta}
          </Text>
          {signal ? <Signal signal={signal} /> : null}
        </View>
      </Pressable>
    </Link>
  );
}

/** The right of a task's row: a dot and a word for an agent, the day otherwise. */
export function Signal({ signal, large }: { signal: NonNullable<TaskSignal>; large?: boolean }) {
  const size = large ? 'text-footnote' : 'text-caption';
  if (signal.kind === 'day') return <Text className={`${size} font-semibold text-muted`}>{signal.text}</Text>;
  const waiting = signal.kind === 'waiting';
  return (
    <View testID={`plan-signal-${signal.kind}`} className="flex-row items-center gap-1.5">
      <View className={`h-1.5 w-1.5 rounded-full ${waiting ? 'bg-waiting' : 'bg-chat-accent'}`} />
      <Text className={`${size} font-semibold ${waiting ? 'text-waiting' : 'text-chat-accent'}`}>{SIGNAL_WORDS[signal.kind]}</Text>
    </View>
  );
}
