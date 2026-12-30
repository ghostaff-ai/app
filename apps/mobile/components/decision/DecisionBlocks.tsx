import type { Block } from '@ghostaff/shared';
import { View } from 'react-native';
import { BlockView, photoRows } from '@/components/photo/PhotoView';

// What the agent drew on a decision (empresa-equipo-decision.md, decision 10): blocks the app draws itself, with the
// same pieces as a photo's, in the card's own colours. The first row is the card's evidence, on its face (CardBody);
// the rest wait under «Saber más».

/** The drawing on the face, one block or two figures side by side, and the blocks left for below. */
export function splitBlocks(blocks: Block[]): { first: Block[]; rest: Block[] } {
  const row = photoRows(blocks)[0];
  const first = !row ? [] : row.kind === 'figures' ? row.figures : [row.block];
  return { first, rest: blocks.slice(first.length) };
}

/** The drawings without the mark on the bar the agent proposes. */
export const unmarked = (blocks: Block[]): Block[] => blocks.map((b) => (b.kind === 'bars' ? { ...b, bars: b.bars.map((bar) => ({ ...bar, marked: false })) } : b));

export function DecisionBlocks({ blocks }: { blocks: Block[] }) {
  if (!blocks.length) return null;
  return (
    <View testID="decision-blocks">
      {photoRows(blocks).map((r, i) =>
        r.kind === 'figures' ? (
          <View key={i} className="flex-row gap-2.5">
            {r.figures.map((f, j) => (
              <View key={j} className="flex-1">
                <BlockView block={f} />
              </View>
            ))}
          </View>
        ) : (
          <BlockView key={i} block={r.block} marked="la que te propone" />
        ),
      )}
    </View>
  );
}
