import type { ChatMessage } from '@ghostaff/shared';
import { giveBackDraft } from './drafts';

/**
 * Messages written on one screen for a chat that opens at once on another (a card's words, Cerebro's question;
 * AGENTS.md, «It feels instant»): the chat shows them being sent before the database has them. Each goes to a
 * destination, `agent:<id>` (that agent's chat) or `thread:<id>`. Once stored the message is handed to the chat
 * listening, which shows it in their place; if it fails, the chat says so and the words go back to its box.
 */

export interface Outgoing {
  key: string;
  body: string;
  /** When it was written, for where it sits in the chat. */
  at: string;
}

export interface OutboxListener {
  /** What is on its way to this destination now. */
  changed: (items: Outgoing[]) => void;
  /** One of them, stored. */
  arrived: (m: ChatMessage) => void;
  /** One of them failed: what to say. */
  failed: (message: string) => void;
}

const pending = new Map<string, Outgoing[]>();
const listeners = new Map<string, Set<OutboxListener>>();
/** A failure nobody was listening for yet: said as the chat starts listening. */
const unheard = new Map<string, string>();
let sent = 0;

const each = (dest: string, f: (l: OutboxListener) => void) => {
  for (const l of listeners.get(dest) ?? []) f(l);
};
const changed = (dest: string) => {
  const items = pending.get(dest) ?? [];
  each(dest, (l) => l.changed(items));
};

/**
 * Sends `body` to `dest` with `store`, shown there as being sent meanwhile. Failed, the chat is told and, with
 * `draft`, the words go back to that chat's box. Resolves with the stored message, or null when it failed.
 */
export function sendThrough(dest: string, body: string, store: () => Promise<ChatMessage>, opts: { draft?: string | null; describe: (e: unknown) => string }): Promise<ChatMessage | null> {
  const item: Outgoing = { key: `outbox:${++sent}`, body, at: new Date().toISOString() };
  pending.set(dest, [...(pending.get(dest) ?? []), item]);
  changed(dest);
  const done = () => {
    pending.set(dest, (pending.get(dest) ?? []).filter((x) => x !== item));
    changed(dest);
  };
  return store().then(
    (m) => {
      each(dest, (l) => l.arrived(m));
      done();
      return m;
    },
    (e: unknown) => {
      done();
      const message = `No se ha enviado «${body}». ${opts.describe(e)}`;
      if (listeners.get(dest)?.size) each(dest, (l) => l.failed(message));
      else unheard.set(dest, message);
      if (opts.draft) giveBackDraft(opts.draft, body);
      return null;
    },
  );
}

/** Listens to what goes to `dest`; told at once what is on its way, and a failure not yet heard. Returns how to stop. */
export function onOutbox(dest: string, l: OutboxListener): () => void {
  const set = listeners.get(dest) ?? new Set();
  set.add(l);
  listeners.set(dest, set);
  l.changed(pending.get(dest) ?? []);
  const kept = unheard.get(dest);
  if (kept) {
    unheard.delete(dest);
    l.failed(kept);
  }
  return () => {
    set.delete(l);
  };
}
