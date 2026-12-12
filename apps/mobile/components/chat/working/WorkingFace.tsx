import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { useReducedMotion } from '@/lib/motion';
import { GHOSTS, type GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// The agent's ghost beside its reply, alive while it works
// (agent-working-look.md, decision 1): it floats with a glow that beats while
// it thinks, leans toward the text while it writes, and smiles for a moment
// when it finishes (its `happy` picture, as in the decision deck). A reply
// that was already finished when it showed gets the ghost as always. `still`
// (the phone asks for less motion): no float, no glow, no lean; the smile
// still shows, without the pop.

const native = Platform.OS !== 'web';
const SIZE = 28;
const GLOW = SIZE + 20;
/** How long the smile stays once the reply is finished. */
export const SMILE_MS = 2600;

export function WorkingFace({ ghost, working, writing, still: stillProp }: { ghost: GhostId; working: boolean; writing: boolean; still?: boolean }) {
  const c = usePalette();
  const reduced = useReducedMotion();
  const still = stillProp ?? reduced;
  const smiling = useSmileWhenDone(working);
  const float = useLoop(working && !still, 900);
  const glow = useLoop(working && !still, 900);
  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!smiling || still) return;
    pop.setValue(0.6);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 140, useNativeDriver: native }).start();
  }, [smiling, still, pop]);

  const move = {
    transform: [
      { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) },
      { rotate: writing ? float.interpolate({ inputRange: [0, 1], outputRange: ['-7deg', '-2deg'] }) : '0deg' },
    ],
  };
  return (
    <View style={{ width: SIZE, height: SIZE }} className="items-center justify-center">
      {working && !still ? (
        <Animated.View
          testID="working-glow"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: 'absolute',
            width: GLOW,
            height: GLOW,
            opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
            transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.1] }) }],
          }}
        >
          <Svg width={GLOW} height={GLOW}>
            <Defs>
              <RadialGradient id="working-glow" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={c.chatAccent} stopOpacity={0.5} />
                <Stop offset="1" stopColor={c.chatAccent} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill="url(#working-glow)" />
          </Svg>
        </Animated.View>
      ) : null}
      <Animated.Image source={GHOSTS[ghost].picture} style={[{ width: SIZE, height: SIZE, opacity: smiling ? 0 : 1 }, move]} resizeMode="contain" accessibilityIgnoresInvertColors />
      {smiling ? (
        <Animated.Image
          testID="working-smile"
          source={GHOSTS[ghost].happy}
          style={{ position: 'absolute', width: SIZE, height: SIZE, transform: [{ scale: pop }] }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </View>
  );
}

/** True for SMILE_MS after `working` turns false, only if it was true while mounted. */
function useSmileWhenDone(working: boolean): boolean {
  const [smiling, setSmiling] = useState(false);
  const was = useRef(working);
  useEffect(() => {
    const finished = was.current && !working;
    was.current = working;
    if (!finished) return;
    setSmiling(true);
    const t = setTimeout(() => setSmiling(false), SMILE_MS);
    return () => clearTimeout(t);
  }, [working]);
  return smiling;
}

/** A value going 0 → 1 → 0 for as long as `on`, each way in `half` ms; 0 when off. */
function useLoop(on: boolean, half: number): Animated.Value {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) {
      v.setValue(0);
      return;
    }
    const ease = Easing.inOut(Easing.sin);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: half, easing: ease, useNativeDriver: native }),
        Animated.timing(v, { toValue: 0, duration: half, easing: ease, useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [on, half, v]);
  return v;
}
