import type { ComponentRef, Ref } from 'react';
import { Animated, Image, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { GHOSTS, type GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// An agent's ghost glowing on top of its card (CardBody), and the same ghost the answered card folds
// into in the deck (DecisionDeck, app-design.md decision 26). With `happy` its eyes smile: the same
// picture with smiling eyes (GHOSTS[id].happy) fades in over it, so only the eyes change.

export const GHOST_BOX = 112;
const PICTURE = 88;

export function GlowingGhost({ ghost, happy, boxRef }: { ghost: GhostId; happy?: Animated.Value; boxRef?: Ref<ComponentRef<typeof View>> }) {
  const c = usePalette();
  return (
    <View ref={boxRef} collapsable={false} style={{ width: GHOST_BOX, height: GHOST_BOX }} className="items-center justify-center">
      <Svg width={GHOST_BOX} height={GHOST_BOX} style={{ position: 'absolute' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={c.chatAccent} stopOpacity={0.45} />
            <Stop offset="1" stopColor={c.chatAccent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={GHOST_BOX / 2} cy={GHOST_BOX / 2} r={GHOST_BOX / 2} fill="url(#glow)" />
      </Svg>
      <Image testID="agent-ghost" source={GHOSTS[ghost].picture} style={{ width: PICTURE, height: PICTURE }} resizeMode="contain" accessibilityIgnoresInvertColors />
      {/* Always there, unseen without `happy`, so the picture is loaded before a card folds into it. */}
      <Animated.Image
        testID="happy-ghost"
        source={GHOSTS[ghost].happy}
        style={{ position: 'absolute', width: PICTURE, height: PICTURE, opacity: happy ?? 0 }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}
