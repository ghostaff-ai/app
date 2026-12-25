import { View } from 'react-native';
import { Avatar } from '@/components/chat/Avatar';
import { AgentFace } from '@/components/ghost/AgentFace';
import type { OwnerLook } from '@/lib/plan';

// Who does a task, as a face: an agent's ghost, or a person's photo or initials (Avatar). The same size
// everywhere it is drawn beside a name; the name itself says who it is to a screen reader.

export function OwnerFace({ look, size = 24 }: { look: OwnerLook; size?: number }) {
  if (look.kind === 'agent')
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
        <AgentFace ghost={look.ghost} appearance={look.appearance} size={size} />
      </View>
    );
  return <Avatar name={look.name} id={look.userId ?? look.name} size={size} />;
}
