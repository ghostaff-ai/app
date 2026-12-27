import { type ChatMessage, messageText } from '@ghostaff/shared';
import type { GhostLook } from '@/lib/team';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { WorkingFace } from '@/components/chat/working/WorkingFace';
import { CaretRight, Icon } from '@/components/icons';
import { usePalette } from '@/lib/theme';

/**
 * An agent's answer as General shows it (docs/plans/ongoing/general-chat.md, decision 8): its ghost and a line or two,
 * on a pill rather than a bubble, so it doesn't take over the people's talk. A tap goes to the whole answer in the agent's chat,
 * where its decisions are; someone who can't see the agent only reads the line.
 */
export function ShortAnswer({ message, look, canOpen }: { message: ChatMessage; look?: GhostLook; canOpen: boolean }) {
  const c = usePalette();
  const working = message.state === 'working';
  const needs = message.ping === 'te_necesita';
  const text = working ? 'Trabajando en ello…' : messageText(message.parts);
  const agentId = message.authorAgentId;
  const open = canOpen && agentId ? () => router.push(`/chat/${agentId}?m=${message.shortAnswer ?? message.shortOf}`) : undefined;
  return (
    <Pressable
      testID="short-answer"
      disabled={!open}
      onPress={open}
      accessibilityRole={open ? 'button' : undefined}
      accessibilityLabel={`${message.authorName}: ${needs ? 'Te necesita. ' : ''}${text}`}
      accessibilityHint={open ? `Abre la respuesta entera en el chat de ${message.authorName}` : undefined}
      className="ml-2 mt-2 min-h-11 flex-row items-center self-start rounded-2xl bg-chip py-1.5 pl-1 pr-3 active:opacity-60"
      style={{ maxWidth: '88%' }}
    >
      <View style={{ width: 30 }}>
        <WorkingFace ghost={look?.ghost ?? 'base'} appearance={look?.appearance ?? null} state={message.state} paused={false} writing={false} />
      </View>
      <Text className="ml-1 shrink text-footnote text-muted" numberOfLines={4}>
        <Text className="font-semibold text-ink">{message.authorName}</Text>
        {needs ? <Text className="font-semibold text-ink"> · Te necesita</Text> : null}
        {'  '}
        {text}
      </Text>
      {open ? (
        <View className="ml-1">
          <Icon icon={CaretRight} size={14} color={c.muted} />
        </View>
      ) : null}
    </Pressable>
  );
}
