import type { AgentAppearance } from '@ghostaff/shared';
import { View } from 'react-native';
import { AgentFace } from '@/components/ghost/AgentFace';
import type { GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';
import { Avatar } from './Avatar';

const BOX = 38;

/** General's face in the header: the first other person over the main agent's ghost, or the ghost alone when nobody else is in. */
export function GroupFace({ person, ghost, appearance = null }: { person: { name: string; id: string } | null; ghost: GhostId; appearance?: AgentAppearance | null }) {
  const c = usePalette();
  if (!person) {
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: BOX, height: BOX }} className="items-center justify-center">
        <AgentFace ghost={ghost} appearance={appearance} size={32} />
      </View>
    );
  }
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: BOX, height: BOX }}>
      <View
        style={{ position: 'absolute', right: 0, bottom: 0, width: 26, height: 26, borderRadius: 13, backgroundColor: '#2A2550' }}
        className="items-center justify-center overflow-hidden"
      >
        <AgentFace ghost={ghost} appearance={appearance} size={26} />
      </View>
      <View style={{ position: 'absolute', left: 0, top: 0, borderRadius: 16, borderWidth: 2, borderColor: c.surface }}>
        <Avatar name={person.name} id={person.id} size={27} />
      </View>
    </View>
  );
}
