import type { AgentAppearance } from '@ghostaff/shared';
import type { ComponentRef, Ref } from 'react';
import { type Animated, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import type { GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';
import { AgentFace } from './AgentFace';

// An agent's ghost glowing on its card (CardBody), and the same ghost the answered card folds
// into in the deck (DecisionDeck, app-design.md decision 26), dressed as it is (AgentFace). With `happy` its eyes
// smile: the same picture with smiling eyes fades in over it, so only the eyes change.

/** On a tray, above its piece. */
export const GHOST_BOX = 112;
/** On a decision, at the left of its question (CardBody). */
export const CARD_GHOST_BOX = 84;
const PICTURE = 88 / 112;

export function GlowingGhost({
  ghost,
  appearance = null,
  size = GHOST_BOX,
  happy,
  boxRef,
}: {
  ghost: GhostId;
  appearance?: AgentAppearance | null;
  size?: number;
  happy?: Animated.Value;
  boxRef?: Ref<ComponentRef<typeof View>>;
}) {
  const c = usePalette();
  const picture = size * PICTURE;
  return (
    <View ref={boxRef} collapsable={false} style={{ width: size, height: size }} className="items-center justify-center">
      <Svg width={size} height={size} style={{ position: 'absolute' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={c.chatAccent} stopOpacity={0.45} />
            <Stop offset="1" stopColor={c.chatAccent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill="url(#glow)" />
      </Svg>
      {/* The smiling eyes always there, unseen without `happy`, so they are loaded before a card folds into it. */}
      <AgentFace ghost={ghost} appearance={appearance} size={picture} happy={happy ?? 0} />
    </View>
  );
}
