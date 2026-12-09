import { type AgentPhoto, goalVerdict } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { formatNumber } from '@/components/photo/PhotoView';
import { Segmented } from '@/components/ui';
import { cardHeadline } from '@/lib/team/card';
import { usePalette } from '@/lib/theme';

// On a phone an agent is two sides of one place (sede-and-trays.md, decision 2):
// «Su mesa», what it keeps and what waits, and «Chat». The switch replaces one
// side with the other, so the back arrow still leads to Equipo.

export type AgentSide = 'desk' | 'chat';

export function AgentSwitch({ agentId, at }: { agentId: string; at: AgentSide }) {
  return (
    <View className="py-2">
      <Segmented<AgentSide>
        label="Su mesa o su chat"
        value={at}
        options={[
          { value: 'desk', label: 'Su mesa', testID: 'agent-desk' },
          { value: 'chat', label: 'Chat', testID: 'agent-write' },
        ]}
        onChange={(side) => router.replace(side === 'chat' ? `/chat/${agentId}` : `/agente/${agentId}`)}
      />
    </View>
  );
}

const VERDICT_WORDS = { ahead: 'Por encima', on: 'En la línea', behind: 'Por debajo' } as const;

/**
 * The agent's goal, one line under the switch in its chat: where it is against where it has to get.
 * A tap opens its desk. Nothing when its photo keeps no goal.
 */
export function GoalStrip({ agentId, photo }: { agentId: string; photo: AgentPhoto | null }) {
  const c = usePalette();
  const headline = cardHeadline(photo ?? undefined);
  if (headline?.kind !== 'goal') return null;
  const { goal } = headline;
  const now = goal.points[goal.points.length - 1]?.[1] ?? goal.base;
  const unit = goal.unit ? ` ${goal.unit}` : '';
  const verdict = goalVerdict(goal);
  const colour = verdict === 'ahead' ? c.ok : verdict === 'behind' ? c.waiting : c.muted;
  const words = `${formatNumber(now)}${unit} de ${formatNumber(goal.target)}${unit}`;
  return (
    <Pressable
      testID="chat-goal"
      accessibilityRole="button"
      accessibilityLabel={`${goal.title}: ${words}${verdict ? `, ${VERDICT_WORDS[verdict].toLowerCase()}` : ''}. Abre su mesa.`}
      onPress={() => router.replace(`/agente/${agentId}`)}
      className="mb-1 flex-row items-center rounded-xl bg-card px-3 py-2 active:opacity-80"
    >
      <Text className="flex-1 text-footnote text-ink" numberOfLines={1}>
        <Text className="font-semibold">{words}</Text> · {goal.title}
      </Text>
      {verdict ? (
        <Text className="ml-2 text-caption font-semibold" style={{ color: colour }}>
          {VERDICT_WORDS[verdict]}
        </Text>
      ) : null}
    </Pressable>
  );
}
