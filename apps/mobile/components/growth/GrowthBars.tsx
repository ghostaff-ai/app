import { GROWTH_NAMES, type Growth, type GrowthCounts, type GrowthMeasure, growthOf, growthParts } from '@ghostaff/shared';
import { Text, View } from 'react-native';

// Dirección's level and the two bars it comes from, on top of «Cerebro» (direccion-goes-after-you.md, decision 8): what it
// knows and what the team does alone, each with what it is made of and what is left to the next step. It never scolds:
// an empty bar says what starts it.

const EMPTY: Record<GrowthMeasure, string> = {
  knows: 'Crece con lo que le cuentas y las cuentas que conectas',
  does: 'Crece con los agentes, las tareas programadas y lo que dejas que decidan solos',
};

function Bar({ measure, counts, growth }: { measure: GrowthMeasure; counts: GrowthCounts; growth: Growth }) {
  const bar = growth[measure];
  const parts = growthParts(counts, measure);
  const left = `${bar.left.toLocaleString('es-ES')} más para subir`;
  return (
    <View testID={`growth-${measure}`} accessible accessibilityLabel={`${GROWTH_NAMES[measure]}: ${parts ?? 'aún nada'}. ${left}`} className="mt-4">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-base text-ink">{GROWTH_NAMES[measure]}</Text>
        <Text className="ml-3 text-footnote text-muted">{left}</Text>
      </View>
      <View className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunk">
        <View testID={`growth-${measure}-fill`} style={{ width: `${Math.round(bar.share * 100)}%` }} className="h-2 rounded-full bg-accent" />
      </View>
      <Text className="mt-1.5 text-footnote text-muted">{parts ?? EMPTY[measure]}</Text>
    </View>
  );
}

export function GrowthBars({ name, counts }: { name: string; counts: GrowthCounts }) {
  const growth = growthOf(counts);
  return (
    <View testID="growth" className="mb-4 mt-4 rounded-3xl bg-card px-4 pb-4 pt-3">
      <Text accessibilityRole="header" className="font-display text-title3 text-ink">
        {name} · Nivel {growth.level}
      </Text>
      <Bar measure="knows" counts={counts} growth={growth} />
      <Bar measure="does" counts={counts} growth={growth} />
    </View>
  );
}
