import { useEffect, useRef } from 'react';

/**
 * Calls `run` when something moves in an agent's chat: a new message, or a reply finishing. `key` is the last
 * message's, '' for a chat with none and null while its history loads. The first key known is what the chat already
 * held, not a move: whoever listens reads by itself on mounting. `run` is kept with useCallback.
 */
export function useWhenChatMoves(agentId: string | undefined, key: string | null, run: () => void): void {
  const seen = useRef<{ agentId: string | undefined; key: string } | null>(null);
  useEffect(() => {
    if (key === null) return;
    const before = seen.current;
    seen.current = { agentId, key };
    if (before && before.agentId === agentId && before.key !== key) run();
  }, [agentId, key, run]);
}
