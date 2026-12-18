import type { PlanMilestone, PlanTask } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Image, Text, View } from 'react-native';
import { Button } from '@/components/ui';
import { proposalsTitle } from '@/lib/plan';
import { GHOSTS, type GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// Dirección's proposals, together (roadmap.md, design 3): one card with an orange dashed border at the top of
// «Por hacer», what it proposes, and one button, «Revisar», which opens them to tick (plan/propuestas). Orange
// because they wait for you.

const SHOWN = 3;

export function ProposalsCard({ tasks, milestones, origin, ghost, compact }: { tasks: readonly PlanTask[]; milestones: readonly PlanMilestone[]; origin: string | null; ghost: GhostId; compact?: boolean }) {
  const c = usePalette();
  const titles = [...milestones.map((m) => `Hito: ${m.title}`), ...tasks.map((t) => t.title)];
  const more = titles.length - SHOWN;
  const face = compact ? 26 : 32;
  return (
    <View testID="plan-proposals" style={{ borderColor: c.waiting, borderWidth: 1.5, borderStyle: 'dashed' }} className={`gap-2.5 rounded-2xl bg-card ${compact ? 'p-3' : 'p-3.5'}`}>
      <View className="flex-row items-center gap-2.5">
        <Image source={GHOSTS[ghost].picture} style={{ width: face, height: face }} resizeMode="contain" accessibilityIgnoresInvertColors />
        <View className="min-w-0 flex-1">
          <Text className="text-[14px] font-semibold leading-[19px] text-ink">{proposalsTitle({ tasks, milestones })}</Text>
          {origin ? (
            <Text className="text-caption text-muted" numberOfLines={1}>
              {origin}
            </Text>
          ) : null}
        </View>
      </View>
      {titles.slice(0, SHOWN).map((t, i) => (
        <Text key={i} className="text-[14px] leading-[19px] text-ink" style={{ paddingLeft: face + 10 }} numberOfLines={2}>
          {t}
        </Text>
      ))}
      {more > 0 ? (
        <Text className="text-footnote text-muted" style={{ paddingLeft: face + 10 }}>
          {more === 1 ? 'y 1 más' : `y ${more} más`}
        </Text>
      ) : null}
      <Button testID="plan-review" label="Revisar" variant="secondary" onPress={() => router.push('/plan/propuestas')} />
    </View>
  );
}
