import type { GoalBlock } from '@ghostaff/shared';
import Svg, { Line, Polyline } from 'react-native-svg';
import { usePalette } from '@/lib/theme';

/**
 * A goal, small: the dashed path from where it started to where it has to get, and the line of
 * where it has been, each point at its date. Only for the eye: whoever draws it says the goal in
 * words beside it.
 */
export function GoalSpark({ goal, colour, width, height, testID }: { goal: GoalBlock; colour: string; width: number; height: number; testID?: string }) {
  const c = usePalette();
  const t0 = Date.parse(goal.from);
  const t1 = Date.parse(goal.by);
  const vals = [goal.base, goal.target, ...goal.points.map((p) => p[1])];
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const x = (d: string) => 2 + (t1 > t0 ? (Date.parse(d) - t0) / (t1 - t0) : 0) * (width - 4);
  const y = (v: number) => (hi === lo ? height / 2 : 2 + (1 - (v - lo) / (hi - lo)) * (height - 4));
  return (
    <Svg testID={testID} width={width} height={height}>
      <Line x1={x(goal.from)} y1={y(goal.base)} x2={x(goal.by)} y2={y(goal.target)} stroke={c.muted} strokeWidth={1} strokeDasharray="3 3" />
      <Polyline points={goal.points.map((p) => `${x(p[0])},${y(p[1])}`).join(' ')} fill="none" stroke={colour} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}
