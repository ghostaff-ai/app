import { Pressable, Text } from 'react-native';
import { Icon, type IconComponent } from '@/components/icons';
import { FOLDED_PANE_WIDTH } from '@/lib/layout';

// What stays of a folded column on a desktop (resizable-panes.md, decision 3):
// a strip with its icon and its name, written down the strip, that opens it again.

export type PaneLabel = 'Mesa' | 'Chat';

const OPEN: Record<PaneLabel, string> = { Mesa: 'Abrir la mesa', Chat: 'Abrir el chat' };

export function FoldedStrip({ label, icon, onOpen }: { label: PaneLabel; icon: IconComponent; onOpen: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={OPEN[label]}
      onPress={onOpen}
      className="flex-1 items-center bg-surface pt-4 active:opacity-60"
      style={{ width: FOLDED_PANE_WIDTH }}
    >
      <Icon icon={icon} size={18} />
      <Text className="mt-3 text-caption text-muted [writing-mode:vertical-rl]">{label}</Text>
    </Pressable>
  );
}
