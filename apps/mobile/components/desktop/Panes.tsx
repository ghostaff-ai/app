import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { FoldablePane } from '@/components/desktop/paneCopy';

// The native twin of Panes.web.tsx. The desktop layout exists only on the web
// (lib/layout.ts), so a phone never draws these; jest resolves this file, so
// the screens' tests see the columns at their default widths, side by side.

export function PaneGroup({ children }: { storageId: string; panelIds?: string[]; children: ReactNode }) {
  return <View className="flex-1 flex-row">{children}</View>;
}

export function Pane({
  defaultSize,
  testID,
  className,
  children,
}: {
  defaultSize?: number | `${number}%`;
  minSize: number;
  maxSize?: number | string;
  keepPixelSize?: boolean;
  testID?: string;
  className?: string;
  children: ReactNode;
} & ({ id: FoldablePane; folds: true } | { id: string; folds?: false })) {
  return (
    <View testID={testID} className={className} style={defaultSize ? { width: defaultSize } : { flex: 1 }}>
      {children}
    </View>
  );
}

export function PaneHandle(_: { before?: FoldablePane; after?: FoldablePane }) {
  return <View className="w-px bg-line" />;
}
