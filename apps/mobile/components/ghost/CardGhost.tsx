import type { AgentAppearance } from '@ghostaff/shared';
import type { ComponentRef, Ref } from 'react';
import { type Animated, View } from 'react-native';
import type { GhostId } from '@/lib/team';
import { AgentFace } from './AgentFace';

/** The ghost of who asks, on a decision's card (CardBody), and the same one the answered card folds into (DecisionDeck). */
export const CARD_GHOST = 132;

export function CardGhost({
  ghost,
  appearance = null,
  happy,
  boxRef,
}: {
  ghost: GhostId;
  appearance?: AgentAppearance | null;
  happy?: Animated.Value;
  boxRef?: Ref<ComponentRef<typeof View>>;
}) {
  return (
    <View ref={boxRef} collapsable={false} style={{ width: CARD_GHOST, height: CARD_GHOST }}>
      {/* The smiling eyes always there, unseen without `happy`, so they are loaded before a card folds into it. */}
      <AgentFace ghost={ghost} appearance={appearance} size={CARD_GHOST} happy={happy ?? 0} />
    </View>
  );
}
