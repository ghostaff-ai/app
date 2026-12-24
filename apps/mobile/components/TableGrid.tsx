import type { ReactNode } from 'react';
import { Text, type TextStyle, View } from 'react-native';
import { SideScroll } from '@/components/SideScroll';

type Align = 'left' | 'center' | 'right' | null;

/**
 * Rows and columns, the same in what an agent draws (PhotoView's table) and in what it writes (Markdown). The columns
 * share the width; more than fit on a phone scroll sideways, with the indicator saying there are more. `labels` is what
 * a screen reader says of each row, with its headers; a row without one is read cell by cell.
 */
export function TableGrid({ header, rows, labels, align = [] }: { header: ReactNode[]; rows: ReactNode[][]; labels: Array<string | null>; align?: Align[] }) {
  const side = (j: number): TextStyle | undefined => (align[j] ? { textAlign: align[j]! } : undefined);
  return (
    <SideScroll contentContainerClassName="min-w-full">
      <View className="flex-1">
        <View className="flex-row border-b border-line pb-1.5" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {header.map((h, j) => (
            <Text key={j} className="min-w-[96px] flex-1 pr-2 text-caption font-semibold text-muted" style={side(j)}>
              {h}
            </Text>
          ))}
        </View>
        {rows.map((r, i) => (
          <View key={i} className={`flex-row py-1.5 ${i > 0 ? 'border-t border-line' : ''}`} accessible={!!labels[i]} accessibilityLabel={labels[i] ?? undefined}>
            {r.map((cell, j) => (
              <Text key={j} className="min-w-[96px] flex-1 pr-2 text-footnote text-ink" style={side(j)}>
                {cell}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </SideScroll>
  );
}
