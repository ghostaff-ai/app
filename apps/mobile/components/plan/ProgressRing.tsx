import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { usePalette } from '@/lib/theme';

// A milestone's progress on the strip (roadmap.md, design 1): done of all, as a ring in ink on a sunk track.
// What it says is also in the strip's label for a screen reader.

const R = 14;
const ROUND = 2 * Math.PI * R;

export function ProgressRing({ done, total, size = 28 }: { done: number; total: number; size?: number }) {
  const c = usePalette();
  const part = total ? done / total : 0;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 36 36">
        <Circle cx={18} cy={18} r={R} fill="none" stroke={c.sunk} strokeWidth={5} />
        {part > 0 ? (
          <Circle
            cx={18}
            cy={18}
            r={R}
            fill="none"
            stroke={c.ink}
            strokeWidth={5}
            strokeDasharray={`${(part * ROUND).toFixed(1)} ${ROUND.toFixed(1)}`}
            strokeLinecap={part < 1 ? 'round' : 'butt'}
            transform="rotate(-90 18 18)"
          />
        ) : null}
      </Svg>
    </View>
  );
}
