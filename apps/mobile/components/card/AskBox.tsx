import { describeError, type Decision } from '@ghostaff/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';
import { ArrowUp, Icon } from '@/components/icons';
import { ErrorText } from '@/components/ui';
import { useEngine } from '@/lib/hooks/useConnections';
import { askerOf } from '@/lib/team';
import { usePalette } from '@/lib/theme';
import { useAuth } from '@/lib/auth/AuthContext';
import { draftKey } from '@/lib/drafts';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { chatOf, sendAboutCard } from '@/lib/writeAboutCard';

/**
 * What you write to the agent about a card, in your own words, above its answer (card-screen.md, PR 3).
 * With `onSend` (a decision that still waits), sending them is the answer: the parent answers with them
 * (Álvaro, 2026-12-13). Without it, they go to the agent's chat with the card quoted, and the chat opens
 * for the reply. The words are the parent's, so an answer given with them takes them along. When no
 * agent row asked and nothing answers with them, there is nowhere to send: they only go with the answer.
 */
export function AskBox({
  card,
  text,
  onText,
  disabled,
  onBusy,
  autoFocus,
  onSend,
}: {
  card: Pick<Decision, 'id' | 'question' | 'agent' | 'action' | 'proposal' | 'proposedBy'>;
  text: string;
  onText: (t: string) => void;
  /** While the card is being answered: the words are on their way with it. */
  disabled?: boolean;
  /** While the words are being sent, so the parent holds its answer back. */
  onBusy?: (busy: boolean) => void;
  /** Opened on purpose (the write button): the keyboard comes up with it. */
  autoFocus?: boolean;
  /** Sending answers with the words: the parent's to do, and to clear them once it is done. */
  onSend?: (text: string) => Promise<void>;
}) {
  const c = usePalette();
  const engine = useEngine();
  const me = useAuth().session?.user.id ?? null;
  const { active } = useActiveOrg();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSend = !!onSend || !!chatOf(card);
  const name = askerOf(card).name;
  const ready = !!text.trim() && !busy && !disabled;

  const send = async () => {
    setBusy(true);
    onBusy?.(true);
    setError(null);
    try {
      if (onSend) {
        await onSend(text.trim());
        return;
      }
      // The chat opens at once with the words being sent (outbox.ts); if they fail, they go back to its box.
      const to = sendAboutCard(engine, card, text.trim(), (chat) => (me && active ? draftKey(me, active.id, chat) : null));
      if (!to) throw new Error('Nadie a quien escribir sobre esto.');
      onText('');
      router.push(to);
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  };

  return (
    <View>
      <View className="min-h-11 flex-row items-end rounded-3xl border border-line bg-card py-1 pl-4 pr-1">
        <TextInput
          testID="ask-agent"
          autoFocus={autoFocus}
          accessibilityLabel={`Escríbele a ${name}`}
          placeholder={`Escríbele a ${name}…`}
          placeholderTextColor={c.muted}
          multiline
          maxLength={2000}
          value={text}
          onChangeText={onText}
          editable={!busy && !disabled}
          className="max-h-32 min-h-9 flex-1 py-2 text-base text-ink"
        />
        {canSend ? (
          <Pressable
            testID="ask-send"
            accessibilityRole="button"
            accessibilityLabel={`Enviar a ${name}`}
            accessibilityState={{ disabled: !ready, busy }}
            onPress={ready ? () => void send() : undefined}
            hitSlop={4}
            className={`ml-1 h-11 w-11 items-center justify-center rounded-full bg-chat-accent ${ready ? '' : 'opacity-30'}`}
          >
            {busy ? <ActivityIndicator color={c.onChatAccent} /> : <Icon icon={ArrowUp} size={18} color={c.onChatAccent} weight="bold" />}
          </Pressable>
        ) : null}
      </View>
      <ErrorText>{error}</ErrorText>
    </View>
  );
}
