import type { PlanState } from '@ghostaff/shared';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { usePalette } from '@/lib/theme';

// A task's state as a shape, never a colour (plan-tab-v2.md): ○ Por hacer, ◐ En marcha, ● Hechas, in ink. The
// columns' headers, a card's «Mover» button and the «Mover» sheet draw it; what it says is in their words.

export function StateIcon({ state, size = 16 }: { state: PlanState; size?: number }) {
  const c = usePalette();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 16 16">
        {state === 'done' ? (
          <>
            <Circle cx={8} cy={8} r={7} fill={c.ink} />
            <Path d="M5 8.2l2 2 4-4.2" fill="none" stroke={c.card} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : (
          <>
            <Circle cx={8} cy={8} r={6.2} fill="none" stroke={state === 'todo' ? c.muted : c.ink} strokeWidth={1.6} />
            {state === 'doing' ? <Path d="M8 3.6a4.4 4.4 0 0 1 0 8.8z" fill={c.ink} /> : null}
          </>
        )}
      </Svg>
    </View>
  );
}
