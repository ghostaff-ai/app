import type { AgentAppearance, ChatMessage } from '@ghostaff/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { useReducedMotion } from '@/lib/motion';
import { AgentFace } from '@/components/ghost/AgentFace';
import type { GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// The agent's ghost beside its reply, alive while it works
// (agent-working-look.md, decision 1): it floats with a glow that beats while
// it thinks, leans toward the text while it writes, and smiles for a moment
// when it finishes (its `happy` picture, as in the decision deck); not when it
// could not finish. A reply that was already finished when it showed, or one
// waiting for an AI account to come back (`paused`), gets the ghost as always. `still`
// (the phone asks for less motion): no float, no glow, no lean; the smile
// still shows, without the pop.

const native = Platform.OS !== 'web';
const SIZE = 28;
const GLOW = SIZE + 20;
/** How long the smile stays once the reply is finished. */
export const SMILE_MS = 2600;

export function WorkingFace({
  ghost,
  appearance = null,
  state,
  paused = false,
  writing,
  still: stillProp,
}: {
  ghost: GhostId;
  /** How it is dressed (AgentFace). */
  appearance?: AgentAppearance | null;
  state: ChatMessage['state'];
  paused?: boolean;
  writing: boolean;
  still?: boolean;
}) {
  const c = usePalette();
  const reduced = useReducedMotion();
  const still = stillProp ?? reduced;
  const working = state === 'working' && !paused;
  // One gradient per glow: on the web every bubble shares one page, where an id must be unique.
  const gradient = `working-glow-${useId().replace(/[^\w-]/g, '')}`;
  const smiling = useSmileWhenDone(state);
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
              <RadialGradient id={gradient} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={c.chatAccent} stopOpacity={0.5} />
                <Stop offset="1" stopColor={c.chatAccent} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill={`url(#${gradient})`} />
          </Svg>
        </Animated.View>
      ) : null}
      <Animated.View style={[{ opacity: smiling ? 0 : 1 }, move]}>
        <AgentFace ghost={ghost} appearance={appearance} size={SIZE} />
      </Animated.View>
      {smiling ? (
        <Animated.View testID="working-smile" style={{ position: 'absolute', transform: [{ scale: pop }] }}>
          <AgentFace ghost={ghost} appearance={appearance} size={SIZE} happy={1} testID="working-smile-face" />
        </Animated.View>
      ) : null}
    </View>
  );
}

/** True for SMILE_MS once the reply goes from working to done while mounted. */
function useSmileWhenDone(state: ChatMessage['state']): boolean {
  const [smiling, setSmiling] = useState(false);
  const was = useRef(state);
  useEffect(() => {
    const finished = was.current === 'working' && state === 'done';
    was.current = state;
    if (!finished) return;
    setSmiling(true);
    const t = setTimeout(() => setSmiling(false), SMILE_MS);
    return () => clearTimeout(t);
  }, [state]);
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
