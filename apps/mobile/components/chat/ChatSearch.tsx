import type { ChatMessage } from '@ghostaff/shared';
import { messageText } from '@ghostaff/shared';
import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { Icon, MagnifyingGlass, X } from '@/components/icons';
import { Button, ErrorText } from '@/components/ui';
import { dayLabel, timeOf } from '@/lib/chat';
import { MESSAGE_GONE, NOT_REACHED } from '@/lib/hooks/useGoToMessage';
import { useChatSearch } from '@/lib/hooks/useChatSearch';
import { usePalette } from '@/lib/theme';

// Searching a chat, as in WhatsApp (docs/plans/ongoing/chat-like-whatsapp.md,
// phase 4): words in all its messages, a voice note's transcript included (what was
// said can be found though it isn't shown), newest first; a tap goes to it.

export function ChatSearch({
  threadId,
  messages,
  onPick,
  onClose,
}: {
  threadId: string | null;
  /** The ones loaded: found at once, while the database looks through the rest. */
  messages: ChatMessage[];
  /** Goes to a message, loading the chat back to it; false when it is no longer there. */
  onPick: (messageId: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const c = usePalette();
  const [query, setQuery] = useState('');
  const { found, state, more, retry } = useChatSearch(threadId, messages, query);
  /** The result being opened, and what went wrong with the last one. */
  const [going, setGoing] = useState<string | null>(null);
  const [notGone, setNotGone] = useState<string | null>(null);
  const latest = useRef<string | null>(null);

  const pick = async (id: string) => {
    latest.current = id;
    setGoing(id);
    setNotGone(null);
    const problem = await onPick(id).then(
      (there) => (there ? null : MESSAGE_GONE),
      (e: unknown) => {
        console.warn('[chat] going to a message', e);
        return NOT_REACHED;
      },
    );
    if (latest.current !== id) return;
    setGoing(null);
    setNotGone(problem);
  };

  const status =
    state === 'asking' ? (
      <View className="flex-row items-center justify-center px-4 py-6" accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={c.muted} />
        <Text className="ml-2 text-footnote text-muted">Buscando en todo el chat…</Text>
      </View>
    ) : state === 'failed' ? (
      <View className="items-center px-4 pb-6" accessibilityLiveRegion="polite">
        <ErrorText>No hemos podido buscar en todo el chat.</ErrorText>
        <View className="mt-3">
          <Button label="Reintentar" variant="secondary" size="small" onPress={retry} />
        </View>
      </View>
    ) : query.trim() && found.length === 0 ? (
      <Text className="px-4 py-6 text-center text-footnote text-muted" accessibilityLiveRegion="polite">
        Nada con «{query.trim()}»
      </Text>
    ) : undefined;

  return (
    <View testID="chat-search" className="flex-1 bg-surface">
      <View className="flex-row items-center border-b border-line px-3 py-2">
        <Icon icon={MagnifyingGlass} size={18} color={c.muted} />
        <TextInput
          autoFocus
          accessibilityLabel="Buscar en el chat"
          placeholder="Buscar en el chat"
          placeholderTextColor={c.muted}
          value={query}
          onChangeText={setQuery}
          className="ml-2 min-h-11 flex-1 text-base text-ink"
        />
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar la búsqueda" onPress={onClose} className="h-11 w-11 items-center justify-center active:opacity-60">
          <Icon icon={X} size={18} color={c.muted} />
        </Pressable>
      </View>
      {notGone ? (
        <View className="border-b border-line px-4 pb-3" accessibilityLiveRegion="polite">
          <ErrorText>{notGone}</ErrorText>
        </View>
      ) : null}
      <FlatList
        testID="chat-search-found"
        data={found}
        keyExtractor={(m) => m.id}
        extraData={going}
        keyboardShouldPersistTaps="handled"
        onEndReached={more}
        onEndReachedThreshold={0.5}
        ListFooterComponent={status}
        renderItem={({ item: m }) => (
          <Pressable accessibilityRole="button" accessibilityState={{ busy: going === m.id }} onPress={() => void pick(m.id)} className="border-b border-line px-4 py-3 active:bg-sunk">
            <View className="flex-row justify-between">
              <Text className="text-footnote font-semibold text-ink">{m.authorName}</Text>
              {going === m.id ? (
                <ActivityIndicator size="small" color={c.muted} />
              ) : (
                <Text className="text-caption text-muted">
                  {dayLabel(m.createdAt)} {timeOf(m.createdAt)}
                </Text>
              )}
            </View>
            <Text className="mt-0.5 text-footnote text-muted" numberOfLines={2}>
              {m.parts.some((p) => p.type === 'voice') ? '🎤 ' : ''}
              {messageText(m.parts)}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );
}
