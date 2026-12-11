import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { PaneLabel } from '@/components/desktop/FoldedStrip';
import type { IconComponent } from '@/components/icons';

// The native twin of Panes.web.tsx. The desktop layout exists only on the web
// (lib/layout.ts), so a phone never draws these; jest resolves this file, so
// the screens' tests see the columns at their default widths, side by side.

export function PaneGroup({ children }: { storageId: string; children: ReactNode }) {
  return <View className="flex-1 flex-row">{children}</View>;
}

export function Pane({
  defaultSize,
  testID,
  className,
  children,
}: {
  id: string;
  label: PaneLabel;
  icon: IconComponent;
  defaultSize?: number;
  minSize: number;
  maxSize?: string;
  keepPixelSize?: boolean;
  testID?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <View testID={testID} className={className} style={defaultSize ? { width: defaultSize } : { flex: 1 }}>
      {children}
    </View>
  );
}

export function PaneHandle(_: { before: string; after: string }) {
  return <View className="w-px bg-line" />;
}
