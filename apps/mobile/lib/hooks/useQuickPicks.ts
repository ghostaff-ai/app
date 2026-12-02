import { isQuickRepliesPart, quickAnswer, type ChatMessage } from '@ghostaff/shared';
import { useCallback, useMemo, useState } from 'react';
import type { RecordedNote } from './useVoiceNote';

type Send = (text: string) => Promise<void>;
type SendVoice = (note: RecordedNote, tagged: string[]) => Promise<void>;

/** What the quick answers under the chat's newest message can do (QuickReplies). */
export interface QuickPicks {
  /** The answers marked so far, in the order they are shown. */
  picked: string[];
  /** A question of one: that answer goes at once. */
  pick: (option: string) => void;
  /** A question of several: marks or unmarks it. */
  toggle: (option: string) => void;
  /** Sends what is marked. */
  sendPicked: () => void;
}

/**
 * Dirección's quick answers on the newest message (direccion-goes-after-you.md), and the box below
 * them: what is marked goes with what the person writes, or just before the voice note they record,
 * so the answers never stop them saying more. Marks belong to one message: a newer one drops them.
 */
export function useQuickPicks({
  last,
  send,
  sendVoice,
  editing,
  onError,
}: {
  /** The chat's newest message, when the person may answer it. */
  last: ChatMessage | null;
  /** The box's send (useMessageActions), which may reply to a quoted message. */
  send: Send;
  sendVoice?: SendVoice;
  /** The box is editing an old message: what it sends is that edit, never an answer. */
  editing: boolean;
  onError: (text: string) => void;
}) {
  const options = useMemo(() => (last?.state === 'done' ? (last.parts.find(isQuickRepliesPart)?.options ?? []) : []), [last]);
  const [marks, setMarks] = useState<{ messageId: string; picked: string[] } | null>(null);
  const lastId = last?.id ?? null;
  const picked = useMemo(
    () => (marks && marks.messageId === lastId ? options.filter((o) => marks.picked.includes(o)) : []),
    [marks, lastId, options],
  );
  const pending = picked.length > 0 && !editing;

  const fail = useCallback(() => onError('No se ha enviado. Prueba de nuevo.'), [onError]);

  const toggle = useCallback(
    (option: string) => {
      if (!lastId) return;
      setMarks((prev) => {
        const now = prev?.messageId === lastId ? prev.picked : [];
        return { messageId: lastId, picked: now.includes(option) ? now.filter((o) => o !== option) : [...now, option] };
      });
    },
    [lastId],
  );

  const sendAnswer = useCallback(
    async (text: string) => {
      await send(text);
      setMarks(null);
    },
    [send],
  );

  const controls: QuickPicks = useMemo(
    () => ({
      picked,
      pick: (option) => void send(option).catch(fail),
      toggle,
      sendPicked: () => void sendAnswer(quickAnswer(picked)).catch(fail),
    }),
    [picked, send, toggle, sendAnswer, fail],
  );

  /** The box's send: with what is marked above it, when there is something. */
  const boxSend = useCallback(async (text: string) => (pending ? sendAnswer(quickAnswer(picked, text)) : send(text)), [pending, picked, send, sendAnswer]);

  /** A voice note: what is marked goes first, as a message of its own, then the note. */
  const boxVoice = useMemo(
    () =>
      sendVoice
        ? async (note: RecordedNote, tagged: string[]) => {
            if (pending) await sendAnswer(quickAnswer(picked));
            await sendVoice(note, tagged);
          }
        : undefined,
    [sendVoice, pending, picked, sendAnswer],
  );

  return { controls, pending, send: boxSend, sendVoice: boxVoice };
}
