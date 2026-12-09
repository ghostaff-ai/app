import type { Block } from '@ghostaff/shared';
import { View } from 'react-native';
import { BlockView } from '@/components/photo/PhotoView';

// What the agent drew on a decision (empresa-equipo-decision.md, decision 10): blocks the app draws
// itself, with the same pieces as a photo's, in the palette around them (the decision in focus is dark).

export function DecisionBlocks({ blocks }: { blocks: Block[] }) {
  if (!blocks.length) return null;
  return (
    <View testID="decision-blocks" className="mt-6">
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} marked="la que te propone" />
      ))}
    </View>
  );
}
