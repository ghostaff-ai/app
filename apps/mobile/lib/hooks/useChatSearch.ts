import { type ChatMessage, messageText } from '@ghostaff/shared';
import { type SearchFrom, searchMessages } from '@ghostaff/shared/services';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isSending } from '../chat';
import { supabase } from '../supabase';

// Searching a chat, all of it (docs/plans/ongoing/chat-like-whatsapp.md, phase 4): the messages loaded are looked
// through here, at once, and the ones before them by the database (search_messages), a page at a time.

/** The person has stopped typing: only then is the database asked. */
const PAUSE_MS = 250;

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const wordsOf = (query: string) => plain(query).split(/\s+/).filter(Boolean);

/** The messages whose words hold every word searched, accents and case aside, as the database finds them; newest first. */
export function findMessages(messages: ChatMessage[], query: string): ChatMessage[] {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  return messages.filter((m) => {
    if (m.deletedAt) return false;
    const said = plain(messageText(m.parts));
    return words.every((w) => said.includes(w));
  }).reverse();
}

/** What the database has answered for one search: `asked` says which. `older` is newest first. */
interface Answer {
  asked: string;
  older: ChatMessage[];
  next: SearchFrom | null;
  state: 'asking' | 'done' | 'failed';
}
const NONE: Answer = { asked: '', older: [], next: null, state: 'done' };

/**
 * What `query` finds in the chat, newest first. `state` is the database's part: `asking` for more than what is
 * shown, `done`, or `failed`, when `retry` asks again. `more` asks for the next page; undefined when there is none.
 */
export function useChatSearch(threadId: string | null, messages: ChatMessage[], query: string) {
  const asked = threadId ? wordsOf(query).join(' ') : '';
  const [answer, setAnswer] = useState<Answer>(NONE);
  // The search on screen now: an answer to an earlier one, or to a page asked before it changed, isn't taken.
  const turn = useRef(0);
  const messagesNow = useRef(messages);
  messagesNow.current = messages;

  const ask = useCallback(
    (from: SearchFrom | null) => {
      if (!threadId || !asked) return;
      const mine = ++turn.current;
      setAnswer((a) => ({ ...a, asked, state: 'asking' }));
      searchMessages(supabase, threadId, asked, from)
        .then(({ found, next }) => {
          if (turn.current === mine) setAnswer((a) => ({ asked, older: from?.id ? [...a.older, ...found] : found, next, state: 'done' }));
        })
        .catch((e: unknown) => {
          console.warn('[chat] search', e);
          if (turn.current === mine) setAnswer((a) => ({ ...a, next: from, state: 'failed' }));
        });
    },
    [threadId, asked],
  );
  // From the oldest message loaded back: the ones after it are looked through here.
  const start = useCallback(() => {
    const oldest = messagesNow.current.find((m) => !isSending(m));
    ask(oldest ? { createdAt: oldest.createdAt, id: null } : null);
  }, [ask]);

  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(start, PAUSE_MS);
    return () => {
      clearTimeout(t);
      turn.current++;
    };
  }, [asked, start]);

  const found = useMemo(() => {
    const loaded = new Set(messages.map((m) => m.id));
    // What an earlier search brought stays while it still matches: the list narrows as the person types.
    return [...findMessages(messages, query), ...findMessages(answer.older.filter((m) => !loaded.has(m.id)).reverse(), query)];
  }, [messages, answer.older, query]);

  const mine = answer.asked === asked;
  const state = !asked ? 'done' : mine ? answer.state : 'asking';
  const { next } = answer;
  return {
    found,
    state,
    more: mine && state === 'done' && next ? () => ask(next) : undefined,
    retry: () => (next?.id ? ask(next) : start()),
  } as const;
}
