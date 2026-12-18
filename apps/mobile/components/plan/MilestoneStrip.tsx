import { Pressable, ScrollView, Text, View } from 'react-native';
import { selection } from '@/lib/haptics';
import type { StripItem } from '@/lib/plan';
import { ProgressRing } from './ProgressRing';

// The months ahead (roadmap.md, design 1): «Todo», then each open milestone with its month and a ring of its
// progress. It is the roadmap and the board's filter at once: a tap shows only that milestone's tasks. A row
// that scrolls sideways on a phone; on a desktop the milestones share the width and wrap.

export function MilestoneStrip({ items, value, onChange, wrap }: { items: readonly StripItem[]; value: string | null; onChange: (id: string | null) => void; wrap?: boolean }) {
  const chips = items.map((m) => {
    const on = m.id === value;
    const said = m.progress ? `${m.title}, ${m.month}: ${m.progress.done} de ${m.progress.total} hechas` : `Todo: ${m.title}`;
    return (
      <Pressable
        key={m.id ?? '*'}
        testID={`plan-strip-${m.id ?? 'todo'}`}
        accessibilityRole="radio"
        accessibilityLabel={said}
        accessibilityState={{ checked: on }}
        onPress={() => {
          if (on) return;
          selection();
          onChange(m.id);
        }}
        style={wrap ? { flexGrow: 1, flexBasis: m.id ? 170 : 120 } : { width: m.id ? 168 : 120 }}
        className={`h-16 flex-row items-center gap-2.5 rounded-2xl border-2 bg-card px-3 ${on ? 'border-ink' : 'border-card active:opacity-70 hover:border-line'}`}
      >
        {m.progress ? <ProgressRing done={m.progress.done} total={m.progress.total} /> : null}
        <View className="min-w-0 flex-1">
          <Text className="text-caption font-semibold text-muted" numberOfLines={1}>
            {m.month}
          </Text>
          <Text className="text-[13px] font-semibold leading-4 text-ink" numberOfLines={2}>
            {m.title}
          </Text>
        </View>
      </Pressable>
    );
  });
  if (wrap)
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel="Hito" className="flex-row flex-wrap gap-2.5">
        {chips}
      </View>
    );
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel="Hito"
      contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
    >
      {chips}
    </ScrollView>
  );
}
