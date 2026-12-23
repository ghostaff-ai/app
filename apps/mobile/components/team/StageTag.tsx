import { Text, View } from 'react-native';
import { type AgentTag, tagLabel } from '@/lib/team/status';
import { usePalette } from '@/lib/theme';

// What an agent is doing, in one tag (team-board.md, decision 3): on its card in Equipo and on its
// page. Only «Te espera» takes the signal colour.

export function StageTag({ tag }: { tag: NonNullable<AgentTag> }) {
  const c = usePalette();
  const waiting = tag.kind === 'waiting';
  return (
    <View
      testID={`tag-${tag.kind}`}
      className="flex-row items-center rounded-full px-2.5 py-1"
      style={{ backgroundColor: waiting ? c.waiting : c.sunk }}
    >
      {tag.kind === 'working' ? <View className="mr-1.5 h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.ink }} /> : null}
      <Text className="text-caption font-semibold" style={{ color: waiting ? c.onWaiting : c.ink }}>
        {tagLabel(tag)}
      </Text>
    </View>
  );
}
