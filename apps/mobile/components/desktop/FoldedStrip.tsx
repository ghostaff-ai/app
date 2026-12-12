import { Pressable, Text } from 'react-native';
import { type FoldablePane, PANES } from '@/components/desktop/paneCopy';
import { Icon } from '@/components/icons';
import { FOLDED_PANE_WIDTH } from '@/lib/layout';

// What stays of a folded column on a desktop (resizable-panes.md, decision 3):
// a strip with its icon and its name, written down the strip, that opens it again.

export function FoldedStrip({ pane, onOpen }: { pane: FoldablePane; onOpen: () => void }) {
  const { name, icon, open } = PANES[pane];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={open}
      onPress={onOpen}
      className="flex-1 items-center bg-surface pt-4 active:opacity-60"
      style={{ width: FOLDED_PANE_WIDTH }}
    >
      <Icon icon={icon} size={18} />
      <Text className="mt-3 text-caption text-muted [writing-mode:vertical-rl]">{name}</Text>
    </Pressable>
  );
}
