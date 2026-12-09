import type { BarsBlock, DecisionBlock, TableBlock } from '@ghostaff/shared';
import { ScrollView, Text, View } from 'react-native';
import { formatNumber, PhotoBlockView } from '@/components/photo/PhotoView';

// What the agent drew on a decision (empresa-equipo-decision.md, decision 10): blocks the app draws
// itself, in the palette around them (the decision in focus is dark), marked as the photo marks its last point: ink, the rest muted. The photo's kinds are drawn by
// the photo's own pieces; bars and a table are a decision's.

export function DecisionBlocks({ blocks }: { blocks: DecisionBlock[] }) {
  if (!blocks.length) return null;
  return (
    <View testID="decision-blocks" className="mt-6">
      {blocks.map((b, i) =>
        b.kind === 'bars' ? <BarsView key={i} b={b} /> : b.kind === 'table' ? <TableView key={i} b={b} /> : <PhotoBlockView key={i} block={b} />,
      )}
    </View>
  );
}

const withUnit = (n: number, unit: string | null) => (unit ? `${formatNumber(n)} ${unit}` : formatNumber(n));

function BarsView({ b }: { b: BarsBlock }) {
  const top = Math.max(...b.bars.map((x) => Math.abs(x.value)), 0);
  return (
    <View testID="decision-bars" className="mb-2.5 rounded-2xl bg-card px-4 py-3.5">
      <Text className="mb-2 text-footnote font-semibold text-ink">{b.title}</Text>
      <View className="gap-2">
        {b.bars.map((x, i) => (
          <View key={i} className="flex-row items-center" accessible accessibilityLabel={`${x.label}: ${withUnit(x.value, b.unit)}`}>
            <Text className={`w-[96px] text-footnote ${x.marked ? 'font-semibold text-ink' : 'text-muted'}`} numberOfLines={2}>
              {x.label}
            </Text>
            <View className="mx-2 h-3 flex-1 justify-center">
              <View
                className={`h-3 rounded ${x.marked ? 'bg-ink' : 'bg-muted opacity-35'}`}
                style={{ width: `${top > 0 ? Math.max(2, (Math.abs(x.value) / top) * 100) : 2}%` }}
              />
            </View>
            <Text className={`text-footnote ${x.marked ? 'font-semibold text-ink' : 'text-ink'}`}>{withUnit(x.value, b.unit)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function TableView({ b }: { b: TableBlock }) {
  return (
    <View testID="decision-table" className="mb-2.5 rounded-2xl bg-card px-4 py-3.5">
      <Text className="mb-2 text-footnote font-semibold text-ink">{b.title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          <View className="flex-row border-b border-line pb-1.5">
            {b.header.map((h, j) => (
              <Text key={j} className="w-[110px] pr-2 text-caption font-semibold text-muted">
                {h}
              </Text>
            ))}
          </View>
          {b.rows.map((r, i) => (
            <View key={i} className={`flex-row py-1.5 ${i > 0 ? 'border-t border-line' : ''}`}>
              {r.map((cell, j) => (
                <Text key={j} className="w-[110px] pr-2 text-footnote text-ink">
                  {cell}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
