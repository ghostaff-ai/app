import { type Agent, type AgentPhoto, type GoalBlock, goalVerdict, type GoalVerdict } from '@ghostaff/shared';
import { listAgentPhotos } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import Svg, { Line, Polyline } from 'react-native-svg';
import { formatNumber } from '@/components/photo/PhotoView';
import { supabase } from '@/lib/supabase';
import { GHOSTS } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// «Cómo va cada área» on Empresa (agent-photo.md, PR 3): the goal each agent
// keeps on its photo, one row each, against its path, the way the panel's
// Dirección showed every area at once. A tap opens the agent's page.

/** Each agent with a goal on its photo: its first one, in the order the agents come. */
export function areaGoals(agents: Agent[], photos: AgentPhoto[]): Array<{ agent: Agent; goal: GoalBlock }> {
  const byAgent = new Map(photos.map((p) => [p.agentId, p]));
  return agents.flatMap((agent) => {
    const goal = byAgent.get(agent.id)?.blocks.find((b): b is GoalBlock => b.kind === 'goal');
    return goal ? [{ agent, goal }] : [];
  });
}

/** The photos of the organisation's agents, read again when Empresa comes back into view. */
export function useAgentPhotos(orgId: string | null) {
  const [photos, setPhotos] = useState<AgentPhoto[]>([]);
  const reload = useCallback(async () => {
    if (!orgId) return setPhotos([]);
    // A nicety on top of Empresa: on an error, the section just isn't there.
    setPhotos(await listAgentPhotos(supabase, orgId).catch(() => []));
  }, [orgId]);
  return { photos, reload };
}

const SHORT: Record<GoalVerdict, string> = { ahead: 'Por encima', on: 'En la línea', behind: 'Por debajo' };

function Spark({ goal, colour }: { goal: GoalBlock; colour: string }) {
  const c = usePalette();
  const w = 44;
  const h = 28;
  const t0 = Date.parse(goal.from);
  const t1 = Date.parse(goal.by);
  const vals = [goal.base, goal.target, ...goal.points.map((p) => p[1])];
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const x = (d: string) => 2 + ((Date.parse(d) - t0) / (t1 - t0)) * (w - 4);
  const y = (v: number) => (hi === lo ? h / 2 : 2 + (1 - (v - lo) / (hi - lo)) * (h - 4));
  return (
    <Svg width={w} height={h}>
      <Line x1={x(goal.from)} y1={y(goal.base)} x2={x(goal.by)} y2={y(goal.target)} stroke={c.muted} strokeWidth={1} strokeDasharray="3 3" />
      <Polyline points={goal.points.map((p) => `${x(p[0])},${y(p[1])}`).join(' ')} fill="none" stroke={colour} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}

export function AreaGoals({ agents, photos }: { agents: Agent[]; photos: AgentPhoto[] }) {
  const c = usePalette();
  const rows = areaGoals(agents, photos);
  if (!rows.length) return null;
  return (
    <View testID="area-goals" className="mt-7">
      <Text accessibilityRole="header" className="mb-2 ml-1 text-footnote text-muted">
        Cómo va cada área
      </Text>
      <View className="rounded-2xl bg-card px-4">
        {rows.map(({ agent, goal }, i) => {
          const verdict = goalVerdict(goal);
          const colour = verdict === 'ahead' ? c.ok : verdict === 'behind' ? c.waiting : c.ink;
          const now = goal.points[goal.points.length - 1]!;
          return (
            <Pressable
              key={agent.id}
              testID={`area-${agent.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${agent.name}: ${goal.title}, ${formatNumber(now[1])}${goal.unit ? ` ${goal.unit}` : ''}${verdict ? `, ${SHORT[verdict].toLowerCase()} del camino` : ''}`}
              onPress={() => router.push(`/agente/${agent.id}`)}
              className={`min-h-16 flex-row items-center py-3 active:opacity-70 ${i > 0 ? 'border-t border-line' : ''}`}
            >
              <Image source={GHOSTS[agent.ghost].picture} style={{ width: 36, height: 36 }} resizeMode="contain" />
              <View className="ml-3 mr-2 flex-1">
                <Text className="text-base font-semibold text-ink" numberOfLines={1}>
                  {agent.name}
                </Text>
                <Text className="text-footnote text-muted" numberOfLines={2}>
                  {goal.title}
                </Text>
              </View>
              <Spark goal={goal} colour={colour} />
              <View className="ml-2 min-w-[72px] items-end">
                <Text className="font-display-medium text-title3 text-ink">
                  {formatNumber(now[1])}
                  {goal.unit ? ` ${goal.unit}` : ''}
                </Text>
                {verdict ? (
                  <Text className="text-caption font-semibold" style={{ color: verdict === 'on' ? c.muted : colour }}>
                    {SHORT[verdict]}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
