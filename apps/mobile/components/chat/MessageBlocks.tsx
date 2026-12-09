import type { Block } from '@ghostaff/shared';
import { View } from 'react-native';
import { BlockSurface, BlockView } from '@/components/photo/PhotoView';

// What an agent drew in its message (sede-and-trays.md, decision 7): numbers clearer as a chart than
// as bullets, under its text, by the same pieces as a photo's and a decision's, sunk into the bubble.

export function MessageBlocks({ blocks }: { blocks: Block[] }) {
  if (!blocks.length) return null;
  return (
    <View testID="message-blocks" className="mt-2">
      <BlockSurface value="sunk">
        {blocks.map((b, i) => (
          <BlockView key={i} block={b} />
        ))}
      </BlockSurface>
    </View>
  );
}
