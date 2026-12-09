import { type Agent, type ChatThread, type FigureBlock, type GoalBlock, goalVerdict, type GoalVerdict, type OrgMember } from '@ghostaff/shared';
import { agentJob } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useId } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import Svg, { Defs, Polyline, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Avatar } from '@/components/chat/Message';
import { Icon, Plus } from '@/components/icons';
import { formatNumber } from '@/components/photo/PhotoView';
import { StageTag } from '@/components/team/StageTag';
import { Button } from '@/components/ui';
import { generalLastLine, shortTime } from '@/lib/chat';
import { GHOSTS } from '@/lib/team';
import { agoLabel, type CardHeadline, goalProgress } from '@/lib/team/card';
import { type AgentTag, departmentLight } from '@/lib/team/status';
import { usePalette } from '@/lib/theme';

// The cards of Equipo on a phone (empresa-equipo-decision.md, decision 4):
// General, one wide card per agent and «Contratar». Their test IDs are the
// ones the list had, which the end-to-end flows tap.

/** General: the people's chat, with their faces and the last thing said. */
export function GeneralCard({ thread, members }: { thread: ChatThread; members: OrgMember[] }) {
  const line = generalLastLine(thread);
  const faces = members.slice(0, 3);
  return (
    <Pressable
      testID="general"
      accessibilityRole="button"
      accessibilityLabel={`General${thread.unread ? ', mensajes sin leer' : ''}`}
      onPress={() => router.push('/general')}
      className="flex-row items-center rounded-3xl bg-card px-4 py-3.5 active:opacity-80"
    >
      <View className="flex-row">
        {faces.map((m, i) => (
          <View key={m.userId} style={{ marginLeft: i === 0 ? 0 : -12, borderRadius: 22, borderWidth: 3 }} className="border-card">
            <Avatar name={m.displayName} id={m.userId} size={38} />
          </View>
        ))}
      </View>
      <View className="ml-3 flex-1">
        <Text className="font-display-medium text-title3 text-ink">General</Text>
        <Text className={`text-footnote ${thread.unread ? 'text-ink' : 'text-muted'}`} numberOfLines={1}>
          {line ?? 'Habla con tu equipo, por audios'}
        </Text>
      </View>
      {line ? (
        <View className="ml-2 items-end">
          <Text className="text-caption text-muted">{shortTime(thread.lastMessageAt)}</Text>
          {thread.unread ? <View testID="general-unread" className="mt-1.5 h-2.5 w-2.5 rounded-full bg-waiting" /> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

/** The agent's picture, small, in its department's light. */
function GhostBadge({ agent }: { agent: Agent }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [r, g, b] = departmentLight(agent.department);
  return (
    <View className="h-14 w-14 overflow-hidden rounded-2xl bg-surface">
      <Svg width="100%" height="100%" style={{ position: 'absolute' }} pointerEvents="none">
        <Defs>
          <RadialGradient id={`light${id}`} cx="50%" cy="72%" rx="70%" ry="70%" fx="50%" fy="72%">
            <Stop offset="0" stopColor={`rgb(${r},${g},${b})`} stopOpacity={0.32} />
            <Stop offset="1" stopColor={`rgb(${r},${g},${b})`} stopOpacity={0.06} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#light${id})`} />
      </Svg>
      <Image
        source={GHOSTS[agent.ghost].picture}
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={{ width: 56, height: 56 }}
        resizeMode="contain"
      />
    </View>
  );
}

const withUnit = (n: number, unit: string | null) => (unit ? `${formatNumber(n)} ${unit}` : formatNumber(n));

const VERDICTS: Record<GoalVerdict, string> = { ahead: 'Por encima', on: 'En la línea', behind: 'Por debajo' };

/** Where a goal's points sit in a box of this size, oldest on the left: an SVG polyline's points. */
export function sparkPoints(values: number[], width: number, height: number): string {
  if (values.length < 2) return '';
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = 2;
  const y = (v: number) => (hi === lo ? height / 2 : pad + (1 - (v - lo) / (hi - lo)) * (height - 2 * pad));
  return values.map((v, i) => `${((i / (values.length - 1)) * (width - 2 * pad) + pad).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
}

const SPARK = { width: 72, height: 22 };

/** The agent's goal: how far it got against where its path says it should be, and how it got there. */
function GoalLine({ goal }: { goal: GoalBlock }) {
  const c = usePalette();
  const verdict = goalVerdict(goal);
  const colour = verdict === 'ahead' ? c.ok : verdict === 'behind' ? c.waiting : c.ink;
  const { done, due } = goalProgress(goal);
  const now = goal.points[goal.points.length - 1]?.[1] ?? goal.base;
  const words = `${withUnit(now, goal.unit)} de ${withUnit(goal.target, goal.unit)}`;
  return (
    <View testID="card-goal" accessible accessibilityLabel={`${goal.title}: ${words}${verdict ? `, ${VERDICTS[verdict].toLowerCase()}` : ''}`}>
      <View className="flex-row justify-between">
        <Text className="mr-2 flex-1 text-footnote text-ink" numberOfLines={1}>
          {goal.title}
        </Text>
        {verdict ? (
          <Text className="text-footnote font-medium" style={{ color: verdict === 'on' ? c.muted : colour }}>
            {VERDICTS[verdict]}
          </Text>
        ) : null}
      </View>
      <View className="mt-1.5 h-1.5 rounded-full bg-sunk">
        <View className="h-full rounded-full" style={{ width: `${done * 100}%`, backgroundColor: colour }} />
        <View style={{ position: 'absolute', left: `${due * 100}%`, top: -3, width: 2, height: 12, marginLeft: -1, backgroundColor: c.ink }} />
      </View>
      <View className="mt-1.5 flex-row items-center justify-between">
        <Text className="text-caption text-muted">{words}</Text>
        {goal.points.length > 1 ? (
          // Inside the goal's own label, which says it in words: the line is only for the eye.
          <Svg testID="card-goal-spark" width={SPARK.width} height={SPARK.height}>
            <Polyline
              points={sparkPoints(goal.points.map((p) => p[1]), SPARK.width, SPARK.height)}
              fill="none"
              stroke={colour}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </Svg>
        ) : null}
      </View>
    </View>
  );
}

/** The agent's first figures, side by side. */
function Figures({ figures }: { figures: FigureBlock[] }) {
  return (
    <View testID="card-figures" className="flex-row gap-2">
      {figures.map((f, i) => (
        <View key={i} accessible accessibilityLabel={`${f.title}: ${withUnit(f.value, f.unit)}`} className="flex-1 rounded-xl bg-surface px-2.5 py-2">
          <Text className="text-caption text-muted" numberOfLines={1}>
            {f.title}
          </Text>
          <Text className="font-display-medium text-[15px] text-ink" numberOfLines={1}>
            {withUnit(f.value, f.unit)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * One agent, wide (empresa-equipo-decision.md, decision 4): its ghost, its name, what it is doing, the
 * headline of its photo, the last thing it did or said and «Hablar». A tap anywhere on it opens its chat too
 * (team-board.md, decision 4); the card itself stays out of the screen reader's way so its buttons
 * can be reached, and «Hablar» says the same. The main agent's card, while decisions wait, leads with
 * «Ver lo que espera».
 */
export function AgentCard({
  agent,
  tag,
  headline,
  last,
  lead,
}: {
  agent: Agent;
  tag: AgentTag;
  headline: CardHeadline;
  /** What it did or said last (`lastWord`). */
  last: { text: string; at: string } | null;
  /** The main agent with decisions waiting: its card leads to them. */
  lead: boolean;
}) {
  const chat = () => router.push(`/chat/${agent.id}`);
  return (
    <Pressable testID={`agent-${agent.ghost}`} accessible={false} onPress={chat} className="gap-3 rounded-3xl bg-card p-4 active:opacity-90">
      <View className="flex-row items-center gap-3">
        <GhostBadge agent={agent} />
        <View className="flex-1">
          <Text className="font-display-medium text-title3 text-ink" numberOfLines={1}>
            {agent.name}
          </Text>
          <Text className="text-footnote text-muted" numberOfLines={2}>
            {agentJob(agent)}
          </Text>
        </View>
        {tag ? <StageTag tag={tag} /> : null}
      </View>
      {headline?.kind === 'goal' ? <GoalLine goal={headline.goal} /> : null}
      {headline?.kind === 'figures' ? <Figures figures={headline.figures} /> : null}
      {last ? (
        <Text testID="card-last" className="text-footnote text-muted" numberOfLines={2}>
          Lo último: {last.text} · {agoLabel(last.at)}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        {lead ? (
          <View className="flex-1">
            <Button testID="agent-waiting" label="Ver lo que espera" onPress={() => router.navigate('/decisiones')} />
          </View>
        ) : null}
        <View className="flex-1">
          <Button testID={`agent-${agent.ghost}-talk`} label="Hablar" variant="secondary" onPress={chat} />
        </View>
      </View>
    </Pressable>
  );
}

/** The last card, for an owner: hire someone. */
export function HireCard() {
  const c = usePalette();
  return (
    <Pressable
      testID="add-agent"
      accessibilityRole="button"
      accessibilityLabel="Contratar un agente"
      onPress={() => router.push('/nuevo-agente')}
      className="min-h-14 flex-row items-center justify-center rounded-3xl border-[1.5px] border-dashed border-line active:opacity-80"
    >
      <Icon icon={Plus} size={18} color={c.ink} weight="bold" />
      <Text className="ml-2 text-base font-semibold text-ink">Contratar</Text>
    </Pressable>
  );
}
