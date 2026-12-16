import type { PhotoProposal } from '@ghostaff/shared';
import { Pressable, Text } from 'react-native';
import { CaretRight, ChartLineUp, Icon } from '@/components/icons';
import { usePalette } from '@/lib/theme';

/**
 * Over the box of an agent's chat on a phone while it proposes a widget (agent-photo.md, PR 5): a tap goes to
 * the widgets, where it is drawn with «Añadir» and «Ahora no». It goes once answered, wherever that was.
 */
export function WidgetProposalBar({ proposal, agentName, onPress }: { proposal: PhotoProposal; agentName: string; onPress: () => void }) {
  const c = usePalette();
  return (
    <Pressable
      testID="widget-proposal-bar"
      accessibilityRole="button"
      accessibilityLabel={`${agentName} te propone un widget: ${proposal.title}`}
      accessibilityHint="Lo abre para añadirlo o no"
      onPress={onPress}
      className="mx-3 mb-2 min-h-12 flex-row items-center rounded-2xl bg-card px-4 py-2 active:opacity-70"
    >
      <Icon icon={ChartLineUp} size={20} />
      <Text className="mx-3 flex-1 text-footnote text-ink" numberOfLines={2}>
        <Text className="font-semibold">Te propone un widget: </Text>
        {proposal.title}
      </Text>
      <Icon icon={CaretRight} size={16} color={c.muted} />
    </Pressable>
  );
}
