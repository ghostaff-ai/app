/** What a chat says when its agent could not be asked to answer. */
export const REPLY_FAILED = 'El agente no ha podido contestar ahora. Prueba de nuevo en un momento.';

/**
 * An agent's reply that could not be started from another screen (a card's, card-screen.md PR 3), told to the
 * chat it was meant for: the person lands there, and without this would wait for a reply that never comes. A
 * failure before the chat listens is kept and told as it starts listening.
 */
const waiting = new Map<string, string>();
const listeners = new Map<string, Set<(message: string) => void>>();

export function replyFailed(threadId: string, message: string): void {
  const heard = listeners.get(threadId);
  if (heard?.size) for (const l of heard) l(message);
  else waiting.set(threadId, message);
}

/** Listens for failures in `threadId`; returns how to stop. */
export function onReplyFailed(threadId: string, listener: (message: string) => void): () => void {
  const set = listeners.get(threadId) ?? new Set();
  set.add(listener);
  listeners.set(threadId, set);
  const kept = waiting.get(threadId);
  if (kept) {
    waiting.delete(threadId);
    listener(kept);
  }
  return () => {
    set.delete(listener);
  };
}
