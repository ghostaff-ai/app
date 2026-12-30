import type { AgentAppearance } from '@ghostaff/shared';
import { View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import type { GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';
import { AgentFace } from './AgentFace';

// An agent's ghost glowing above a tray's piece (TrayDeck), dressed as it is (AgentFace).

const BOX = 112;
const PICTURE = 88;

export function GlowingGhost({ ghost, appearance = null }: { ghost: GhostId; appearance?: AgentAppearance | null }) {
  const c = usePalette();
  return (
    <View style={{ width: BOX, height: BOX }} className="items-center justify-center">
      <Svg width={BOX} height={BOX} style={{ position: 'absolute' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={c.chatAccent} stopOpacity={0.45} />
            <Stop offset="1" stopColor={c.chatAccent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={BOX / 2} cy={BOX / 2} r={BOX / 2} fill="url(#glow)" />
      </Svg>
      <AgentFace ghost={ghost} appearance={appearance} size={PICTURE} />
    </View>
  );
}
