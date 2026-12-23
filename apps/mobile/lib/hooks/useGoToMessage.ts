import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Opening a chat at a message: the one its link names (`openAt`), or one picked in its search. The search gives way
 * to the chat once it is loaded back to the message; the list goes to `startAt`, and `onStarted` forgets it, so the
 * chat doesn't go there again when the search closes. `pick` is false when the message is no longer there.
 */
export function useGoToMessage(reach: (messageId: string) => Promise<boolean>, openAt?: string) {
  const [searching, setOpen] = useState(false);
  /** The last thing asked: one picked before another, or before the search was closed, isn't gone to. */
  const turn = useRef(0);
  const setSearching = useCallback((open: boolean) => {
    turn.current++;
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
  const onStarted = useCallback(() => setStartAt(undefined), []);
  return { searching, setSearching, startAt, onStarted, pick };
}
