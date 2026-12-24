import { useCallback, useEffect, useRef, useState } from 'react';

export const MESSAGE_GONE = 'Ese mensaje ya no está en el chat.';
export const NOT_REACHED = 'No hemos podido ir a ese mensaje. Prueba de nuevo.';

/**
 * Going to a message of a chat: the one its link names (`openAt`), one picked in its search, a quote or the pinned
 * one. The search gives way to the chat once it is loaded back to the message; the list goes to `startAt`, and
 * `onStarted` forgets it, so the chat doesn't go there again when the search closes. `pick` is false when the
 * message is no longer there. `jumpTo` goes at once to one in the list (`jumpRef`, which the list fills), loads the
 * chat back to one that isn't, and tells `onError` when it can't. It stays the same function while `reach` and
 * `onError` do, or the messages draw again.
 */
export function useGoToMessage(reach: (messageId: string) => Promise<boolean>, openAt?: string, onError?: (e: string) => void) {
  const [searching, setOpen] = useState(false);
  const searchingNow = useRef(false);
  /** The last thing asked: one picked before another, or before the search was closed, isn't gone to. */
  const turn = useRef(0);
  const setSearching = useCallback((open: boolean) => {
    turn.current++;
    searchingNow.current = open;
    setOpen(open);
  }, []);
  const [startAt, setStartAt] = useState(openAt);
  useEffect(() => setStartAt(openAt), [openAt]);
  const pick = useCallback(
    async (messageId: string) => {
      const mine = ++turn.current;
      const there = await reach(messageId);
      if (there && turn.current === mine) {
        setStartAt(messageId);
        setSearching(false);
      }
      return there;
    },
    [reach, setSearching],
  );
  const jumpRef = useRef<((messageId: string) => boolean) | null>(null);
  const jumpTo = useCallback(
    (messageId: string) => {
      // While the search is open the list isn't on screen: what it left in the ref goes nowhere.
      if (!searchingNow.current && jumpRef.current?.(messageId)) {
        turn.current++;
        return;
      }
      const mine = turn.current + 1;
      const failed = (text: string) => {
        if (turn.current === mine) onError?.(text);
      };
      pick(messageId).then(
        (there) => {
          if (!there) failed(MESSAGE_GONE);
        },
        (e: unknown) => {
          console.warn('[chat] going to a message', e);
          failed(NOT_REACHED);
        },
      );
    },
    [pick, onError],
  );
  const onStarted = useCallback(() => setStartAt(undefined), []);
  return { searching, setSearching, startAt, onStarted, pick, jumpRef, jumpTo };
}
