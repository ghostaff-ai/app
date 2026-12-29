import { GROWTH_NAMES } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';
import type { GrowthGain } from '@/lib/hooks/useGrowth';

/**
 * The «+1» after an answer or an automation, small, over the box in Dirección's chat (direccion-goes-after-you.md, decision 8): which
 * bar grew, and the level when it went up. It goes when the person writes again; a tap opens the bars.
 */
export function GrowthLine({ gain }: { gain: GrowthGain | null }) {
  if (!gain) return null;
  const text = [...gain.gains.map((g) => `+${g.by} en «${GROWTH_NAMES[g.measure]}»`), ...(gain.level ? [`Nivel ${gain.level}`] : [])].join(' · ');
  return (
    <Pressable
      testID="growth-gain"
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint="Abre de dónde sale su nivel"
      onPress={() => router.push('/empresa/memoria')}
      hitSlop={8}
      className="mx-2 mb-1 self-start rounded-2xl bg-card px-3 py-1.5 active:opacity-70"
    >
      <Text className="text-footnote text-muted">{text}</Text>
    </Pressable>
  );
}
