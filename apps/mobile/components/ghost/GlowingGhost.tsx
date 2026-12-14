import type { ComponentRef, Ref } from 'react';
import { Animated, Image, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { GHOSTS, type GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// An agent's ghost glowing on its card (CardBody), and the same ghost the answered card folds
// into in the deck (DecisionDeck, app-design.md decision 26). With `happy` its eyes smile: the same
// picture with smiling eyes (GHOSTS[id].happy) fades in over it, so only the eyes change.

/** On a tray, above its piece. */
export const GHOST_BOX = 112;
/** On a decision, at the left of its question (CardBody). */
export const CARD_GHOST_BOX = 84;
const PICTURE = 88 / 112;

export function GlowingGhost({ ghost, size = GHOST_BOX, happy, boxRef }: { ghost: GhostId; size?: number; happy?: Animated.Value; boxRef?: Ref<ComponentRef<typeof View>> }) {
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
      <Image testID="agent-ghost" source={GHOSTS[ghost].picture} style={{ width: picture, height: picture }} resizeMode="contain" accessibilityIgnoresInvertColors />
      {/* Always there, unseen without `happy`, so the picture is loaded before a card folds into it. */}
      <Animated.Image
        testID="happy-ghost"
        source={GHOSTS[ghost].happy}
        style={{ position: 'absolute', width: picture, height: picture, opacity: happy ?? 0 }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}
