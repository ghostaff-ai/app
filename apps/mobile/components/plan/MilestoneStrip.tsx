import { Pressable, ScrollView, Text, View } from 'react-native';
import { Icon, Plus } from '@/components/icons';
import { selection } from '@/lib/haptics';
import type { StripItem } from '@/lib/plan';
import { usePalette } from '@/lib/theme';
import { useDropZone } from './BoardDrag';
import { ProgressRing } from './ProgressRing';

// The months ahead (roadmap.md, design 1): «Todo», then each open milestone with its month and a ring of its
// progress. It is the roadmap and the board's filter at once: a tap shows only that milestone's tasks. A row
// that scrolls sideways on a phone; on a desktop the milestones share the width and wrap, and a card dragged
// onto one goes to it (plan-tab-v2.md). It ends with a dashed tile that writes a new milestone.

export function MilestoneStrip({
  items,
  value,
  onChange,
  onNew,
  wrap,
}: {
  items: readonly StripItem[];
  value: string | null;
  onChange: (id: string | null) => void;
  onNew: () => void;
  wrap?: boolean;
}) {
  const c = usePalette();
  const chips = items.map((m) => <Chip key={m.id ?? '*'} item={m} on={m.id === value} onChange={onChange} wrap={!!wrap} />);
  const tile = (
    <Pressable
      testID="plan-strip-new"
      accessibilityRole="button"
      accessibilityLabel="Nuevo hito"
      onPress={onNew}
      style={wrap ? { flexGrow: 0, flexShrink: 1, flexBasis: 150 } : { width: 96 }}
      className={`h-16 items-center justify-center rounded-2xl border-2 border-dashed border-line active:opacity-70 hover:border-muted ${wrap ? 'flex-row gap-2' : 'gap-0.5'}`}
    >
      <Icon icon={Plus} size={16} color={c.muted} weight="bold" />
      <Text className={`${wrap ? 'text-[14px]' : 'text-footnote'} font-semibold text-muted`}>{wrap ? 'Nuevo hito' : 'Hito'}</Text>
    </Pressable>
  );
  if (wrap)
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel="Hito" className="flex-row flex-wrap gap-2.5">
        {chips}
        {tile}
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
      {tile}
    </ScrollView>
  );
}

function Chip({ item: m, on, onChange, wrap }: { item: StripItem; on: boolean; onChange: (id: string | null) => void; wrap: boolean }) {
  // «Todo» is no milestone: nothing lands on it.
  const zone = useDropZone(m.id ? `chip:${m.id}` : 'chip:*', m.id ? { milestone: m.id } : {});
  const target = zone.over && m.id !== null;
  const said = m.progress ? `${m.title}, ${m.month}: ${m.progress.done} de ${m.progress.total} hechas` : `Todo: ${m.title}`;
  return (
    <View ref={m.id ? zone.ref : undefined} style={wrap ? { flexGrow: 1, flexBasis: m.id ? 170 : 120 } : { width: m.id ? 168 : 120 }}>
      <Pressable
        testID={`plan-strip-${m.id ?? 'todo'}`}
        accessibilityRole="radio"
        accessibilityLabel={said}
        accessibilityState={{ checked: on }}
        onPress={() => {
          if (on) return;
          selection();
          onChange(m.id);
        }}
        className={`h-16 flex-row items-center gap-2.5 rounded-2xl border-2 px-3 ${
          target ? 'border-dashed border-ink bg-sunk' : on ? 'border-ink bg-card' : 'border-card bg-card active:opacity-70 hover:border-line'
        }`}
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
    </View>
  );
}
