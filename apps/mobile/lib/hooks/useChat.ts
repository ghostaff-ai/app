import { describeError } from '@ghostaff/shared';
import { type AgentLevel, type ChatMember, type ChatMessage, type ChatThread, isVoicePart, type MessagePart, messageText, type OrgMember, quotePart, type Reaction } from '@ghostaff/shared';
import type { Typing } from '@ghostaff/shared/services';
import {
  askAgent,
  CHAT_PAGE,
  chatWith,
  deleteMessage,
  editMessage,
  forwardToAgent,
  joinTyping,
  listReactions,
  pinMessage,
  reactTo,
  subscribeToReactions,
  type EngineAccess,
  getAgentDraftByThread,
  getThread,
  listChatMembers,
  listMembers,
  listMessages,
  listMessagesBackTo,
  listThreads,
  markThreadRead,
  myAgentLevels,
  myReadMark,
  readByAllUntil,
  postMessage,
  type OutgoingFile,
  sendFileToThread,
  stopReply,
  subscribeToThread,
  type ThreadHead,
  transcribeVoiceNote,
  voiceNoteUrl,
} from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { isSending, SENDING } from '../chat';
import { onOutbox, type Outgoing } from '../outbox';
import { onReplyFailed } from '../replyFailures';
import { type Destination, enqueueNote, onNoteStored, queuedNotes, type QueuedNote, subscribeToQueue } from '../sendQueue';
import { connection } from '../connection';
import { peekCache, readCache, useCached, writeCache } from '../cache';
import { supabase } from '../supabase';
import { useEngine } from './useConnections';
import type { RecordedNote } from './useVoiceNote';

// The team chat's data for the screens (docs/plans/ongoing/team-chat.md). All
// of it goes through @ghostaff/shared/services; row-level security decides what
// each person gets.


/** The agents' chats the person may see in the organisation, newest first; with `agentId`, that agent's. */
export function useThreads(orgId: string | null, agentId?: string) {
  const fetch = useCallback(() => listThreads(supabase, orgId!, agentId), [orgId, agentId]);
  const { data, ...rest } = useCached<ChatThread[]>(orgId ? `threads:${orgId}:${agentId ?? ''}` : null, orgId ? fetch : null, []);
  return { threads: data, ...rest };
}

/** The organisation's members, by name. */
export function useMembers(orgId: string | null) {
  const fetch = useCallback(() => listMembers(supabase, orgId!), [orgId]);
  const { data, ...rest } = useCached<OrgMember[]>(orgId ? `members:${orgId}` : null, orgId ? fetch : null, []);
  return { members: data, ...rest };
}

/** Who is in an agent's chat (its info screen): everyone who may see it, owners first. */
export function useChatMembers(agentId: string | null) {
  const fetch = useCallback(() => listChatMembers(supabase, agentId!), [agentId]);
  const { data, ...rest } = useCached<ChatMember[]>(agentId ? `chatMembers:${agentId}` : null, agentId ? fetch : null, []);
  return { members: data, ...rest };
}

/** The person's level on each agent they may see, by agent id. */
export function useMyLevels(orgId: string | null) {
  const fetch = useCallback(() => myAgentLevels(supabase, orgId!), [orgId]);
  const { data, ...rest } = useCached<Record<string, AgentLevel>>(orgId ? `levels:${orgId}` : null, orgId ? fetch : null, {});
  return { levels: data, ...rest };
}

const transcription = (m: ChatMessage) => m.parts.find(isVoicePart)?.transcription;

/** Whether `next` is a later version of the same message than `prev` (an agent's reply changes as it is written). */
function isNewer(prev: ChatMessage, next: ChatMessage): boolean {
  // A voice note's transcript, once there (or once it is known nobody spoke), is never undone by an older copy.
  const before = transcription(prev);
  if ((before === 'done' || before === 'empty') && transcription(next) === 'pending') return false;
  if (prev.state !== 'working') return next.state !== 'working';
  if (next.state !== 'working') return true;
  return messageText(next.parts).length >= messageText(prev.parts).length;
}

/**
 * In the order they were written. Not localeCompare: the database writes a whole second without its fraction, and
 * the alphabet has «10:00:00.001+00:00» before «10:00:00+00:00».
 */
function byTime(a: ChatMessage, b: ChatMessage): number {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
}

/**
 * Adds a message, or its later version (it arrives from post_message, from the
 * history and from Realtime, and an agent's reply arrives many times as it grows).
 */
export function addMessage(list: ChatMessage[], m: ChatMessage): ChatMessage[] {
  const i = list.findIndex((x) => x.id === m.id);
  if (i >= 0) {
    const prev = list[i];
    if (!prev || !isNewer(prev, m)) return list;
    const next = list.slice();
    next[i] = m;
    return next;
  }
  const next = [...list, m];
  // Realtime may deliver out of order; keep them in the order they were written.
  return next.sort(byTime);
}

let sent = 0;

/** A message of yours with these parts as it will show once stored; last in the chat, whatever this phone's clock says. */
export function pendingMessage(threadId: string, me: string | null, parts: MessagePart[], after: ChatMessage | undefined): ChatMessage {
  const last = after ? Date.parse(after.createdAt) + 1 : 0;
  return {
    id: `${SENDING}${++sent}`,
    threadId,
    authorKind: 'person',
    authorUserId: me,
    authorAgentId: null,
    authorName: '',
    parts,
    state: 'done',
    steps: [],
    createdAt: new Date(Math.max(Date.now(), last)).toISOString(),
  };
}

/** How a reply quotes `quoted`, as post_message writes it. */
const quoteOf = (quoted: ChatMessage | null | undefined): MessagePart[] =>
  quoted ? [quotePart(quoted)] : [];

/** Your words as they will show once stored, with the message they quote. */
export function sendingMessage(threadId: string, me: string | null, body: string, quoted: ChatMessage | null, after: ChatMessage | undefined): ChatMessage {
  return pendingMessage(threadId, me, [...quoteOf(quoted), { type: 'text', text: body }], after);
}

/** A voice note on its way as it will show once stored: its length and waveform, its transcript to come. `failed` when it won't go by itself. */
export function queuedMessage(n: QueuedNote, threadId: string, after: ChatMessage | undefined): ChatMessage {
  const voice = { type: 'voice', path: `${SENDING}${n.id}`, mediaType: n.mimeType, durationMs: n.durationMs, transcription: 'pending', waveform: n.waveform };
  const m = pendingMessage(threadId, n.owner, [...(n.quote ? [n.quote.part] : []), voice], after);
  const last = after ? Date.parse(after.createdAt) + 1 : 0;
  return { ...m, id: `${SENDING}${n.id}`, state: n.state === 'failed' ? 'failed' : 'done', createdAt: new Date(Math.max(Date.parse(n.at), last)).toISOString() };
}

/** A photo or a document as it will show once stored, drawn from where it is on the phone (`local`) meanwhile. */
export function sendingFile(threadId: string, me: string | null, file: OutgoingFile, local: string | null, quoted: ChatMessage | null, after: ChatMessage | undefined): ChatMessage {
  const m = pendingMessage(threadId, me, [], after);
  const doc = { type: 'document', path: local ?? m.id, mediaType: file.mediaType, name: file.name, size: file.data.size, ...(file.width && file.height ? { width: file.width, height: file.height } : {}) };
  return { ...m, parts: [...quoteOf(quoted), doc, ...(file.caption ? [{ type: 'text', text: file.caption }] : [])] };
}

/**
 * Adds a message as addMessage does; one of yours new to the list also takes the place of its copy still being
 * sent, when Realtime brings it before post_message answers.
 */
export function settle(list: ChatMessage[], m: ChatMessage): ChatMessage[] {
  if (m.authorKind === 'person' && !list.some((x) => x.id === m.id)) {
    const text = messageText(m.parts);
    const copy = list.findIndex((x) => isSending(x) && x.authorUserId === m.authorUserId && messageText(x.parts) === text);
    if (copy >= 0) list = list.filter((_, i) => i !== copy);
  }
  return addMessage(list, m);
}

/**
 * What another screen is sending to `dest` (outbox.ts: a card's words, Cerebro's question), as messages being sent.
 * Once stored, each is handed to `arrived`; a failure, to `failed`.
 */
function useOutgoing(dest: string | null, me: string | null, arrived: (m: ChatMessage) => void, failed: (message: string) => void): ChatMessage[] {
  const [items, setItems] = useState<Outgoing[]>([]);
  const on = useRef({ arrived, failed });
  on.current = { arrived, failed };
  useEffect(() => {
    setItems([]);
    if (!dest) return;
    return onOutbox(dest, { changed: setItems, arrived: (m) => on.current.arrived(m), failed: (e) => on.current.failed(e) });
  }, [dest]);
  return useMemo(() => items.map((i) => ({ ...sendingMessage('', me, i.body, null, undefined), id: `${SENDING}${i.key}`, createdAt: i.at })), [items, me]);
}

/** The chat with what is on its way to it after it, each once: one Realtime already brought isn't shown twice. */
export function withOutgoing(messages: ChatMessage[], outgoing: ChatMessage[]): ChatMessage[] {
  if (!outgoing.length) return messages;
  const waiting = outgoing.filter(
    (o) => !messages.some((m) => m.authorKind === 'person' && m.authorUserId === o.authorUserId && !isSending(m) && messageText(m.parts) === messageText(o.parts) && Date.parse(m.createdAt) >= Date.parse(o.createdAt) - 60_000),
  );
  return waiting.length ? [...messages, ...waiting] : messages;
}

/**
 * The chat with the voice notes on their way to `dest` after it (sendQueue.ts). One the chat already has, by its id,
 * isn't shown twice: Realtime may bring it before the engine answers.
 */
function useWithQueued(dest: Destination | null, threadId: string | null, me: string | null, messages: ChatMessage[], stored: (m: ChatMessage) => void): ChatMessage[] {
  const queue = useSyncExternalStore(subscribeToQueue, queuedNotes, queuedNotes);
  const on = useRef(stored);
  on.current = stored;
  useEffect(() => (dest ? onNoteStored(dest, (m) => on.current(m)) : undefined), [dest]);
  return useMemo(() => {
    const waiting = queue.filter((n) => n.dest === dest && n.owner === me && !messages.some((m) => m.id === n.id));
    return waiting.reduce((list, n) => [...list, queuedMessage(n, threadId ?? '', list[list.length - 1])], messages);
  }, [queue, dest, threadId, me, messages]);
}

/** What a queued note quotes, of the messages on screen. */
const quoteIn = (messages: ChatMessage[], id: string | null | undefined): QueuedNote['quote'] => {
  const quoted = id ? messages.find((m) => m.id === id) : undefined;
  return quoted ? { id: quoted.id, part: quotePart(quoted) } : null;
};

/**
 * The agent's reply being written now, if any (the newest «working» one): the composer can stop it. Never General's
 * short version of one being written in the agent's chat: it is stopped there.
 */
export function writingReply(list: ChatMessage[]): ChatMessage | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]!;
    if (m.authorKind === 'agent' && m.state === 'working' && !m.shortOf) return m;
  }
  return null;
}

/**
 * When the chat reads its messages again after the person writes, while it waits for the
 * answer. Realtime doesn't promise delivery: an agent's reply once never arrived on a healthy
 * channel (docs/incidents/2026-11-30-chat-reply-missed.md), so a lost event costs seconds.
 */
const CATCH_UP_MS = [2_000, 5_000, 10_000, 20_000, 40_000, 80_000];

/** How long an import (chat-import.md) is quiet before the chat reads again what it brought: it writes hundreds a second. */
const IMPORT_SETTLES_MS = 2_000;

/** How many of a chat's latest messages stay on the phone, so it opens with them at once (cache.ts). */
const KEPT_MESSAGES = 40;
/** A chat's messages are written to the phone this long after they last changed: a reply being written changes many times. */
const KEEP_AFTER_MS = 1_000;
const keptMessages = (threadId: string) => `messages:${threadId}`;
const keptHead = (threadId: string) => `head:${threadId}`;

/** Two stretches of a chat as one, each message once, in its later version, in the order they were written. */
function merge(more: ChatMessage[], live: ChatMessage[]): ChatMessage[] {
  const all = new Map(live.map((m) => [m.id, m]));
  for (const m of more) {
    const shown = all.get(m.id);
    if (!shown || isNewer(shown, m)) all.set(m.id, m);
  }
  return [...all.values()].sort(byTime);
}

/**
 * One thread, live: its messages, new ones as anyone writes them, marked read
 * while the person can see it. `send` writes as the signed-in person.
 * `expectReply` reads the messages again a few times (CATCH_UP_MS); for a thread
 * that isn't open yet, once it is. With `reachBack`, a message older than the
 * latest ones it loads (a card's «Ver en el chat», card-screen.md), it loads
 * back to that message too. `loadOlder` loads the page before the oldest one
 * loaded; undefined while there is none. `hidden`: its screen is up but shows something else, so nothing is read.
 */
export function useThread(threadId: string | null, reachBack?: string, hidden = false) {
  const [head, setHead] = useState<ThreadHead | null | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** The person's read mark when the chat opened: where «sin leer» begins. Undefined until known. */
  const [openedAt, setOpenedAt] = useState<string | null | undefined>(undefined);
  const [markRead, onScreen] = useMarkReadWhileSeen(threadId, hidden);
  const catchUp = useRef<(() => void) | null>(null);
  const catchUpPending = useRef(false);
  const messagesNow = useRef(messages);
  messagesNow.current = messages;
  const threadNow = useRef(threadId);
  threadNow.current = threadId;
  const [hasOlder, setHasOlder] = useState(false);
  /** The chat the database has answered for: only then is what is on screen kept on the phone. */
  const [fresh, setFresh] = useState<string | null>(null);

  useEffect(() => {
    if (!threadId || fresh !== threadId) return;
    const ms = messages.filter((m) => m.threadId === threadId && !isSending(m));
    if (!ms.length) return;
    const t = setTimeout(() => writeCache(keptMessages(threadId), ms.slice(-KEPT_MESSAGES)), KEEP_AFTER_MS);
    return () => clearTimeout(t);
  }, [threadId, fresh, messages]);

  useEffect(() => {
    if (!threadId) return;
    let alive = true;
    let timers: ReturnType<typeof setTimeout>[] = [];
    let importing: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    setHasOlder(false);
    setOpenedAt(undefined);
    // What the phone kept of this chat, shown until the database answers; then whatever of it that answer lacks goes.
    let kept = new Set<string>();
    const show = (ms: ChatMessage[] | undefined, h: ThreadHead | undefined) => {
      if (!alive || !first) return;
      if (h) setHead((now) => now ?? h);
      if (!ms?.length) return;
      kept = new Set(ms.map((m) => m.id));
      setMessages((live) => (live.length ? live : ms));
    };
    const peeked = peekCache<ChatMessage[]>(keptMessages(threadId));
    if (peeked) show(peeked, peekCache<ThreadHead>(keptHead(threadId)));
    else void Promise.all([readCache<ChatMessage[]>(keptMessages(threadId)), readCache<ThreadHead>(keptHead(threadId))]).then(([ms, h]) => show(ms, h));
    // Read once, before the chat is marked read (the first load's markRead.found()).
    let mark: Promise<string | null> | null = myReadMark(supabase, threadId).catch(() => null);
    let failed: string | null = null;
    const load = () =>
      Promise.all([getThread(supabase, threadId), listMessages(supabase, threadId), mark])
        .then(([h, ms, m]) => {
          if (!alive) return;
          if (mark) {
            setOpenedAt(m ?? null);
            mark = null;
          }
          setHead(h);
          if (first && kept.size) {
            const fetched = new Set(ms.map((m) => m.id));
            setMessages((live) => ms.reduce(settle, live.filter((m) => !kept.has(m.id) || fetched.has(m.id))));
          } else setMessages((live) => ms.reduce(settle, live));
          if (first) setHasOlder(ms.length >= CHAT_PAGE);
          if (h) writeCache(keptHead(threadId), h);
          first = false;
          // Read now: a failure to read is over. Any other (a message that didn't go) stays.
          setError((e) => (e === failed ? null : e));
          setFresh(threadId);
          if (h) markRead.found();
        })
        .catch((e: unknown) => {
          if (!alive) return;
          failed = describeError(e).text;
          setError(failed);
          setHead((h) => h ?? null);
        });
    // An import in progress: not one message at a time, but what it brought to the stretch on screen, once it settles.
    const readImported = async () => {
      const oldest = messagesNow.current[0];
      const short = !oldest || messagesNow.current.length < CHAT_PAGE;
      const ms = short ? await listMessages(supabase, threadId) : ((await listMessagesBackTo(supabase, threadId, oldest.id, null)) ?? []);
      if (!alive) return;
      const gap = short && ms.length >= CHAT_PAGE;
      // A short chat may now have more than a page between its old messages and its new ones: from the page on, no gap.
      setMessages((live) => merge(ms, gap ? live.filter((m) => m.createdAt >= ms[0]!.createdAt) : live));
      if (gap) setHasOlder(true);
    };
    const imported = (m: ChatMessage) => {
      const now = messagesNow.current;
      if (now.length >= CHAT_PAGE && Date.parse(m.createdAt) < Date.parse(now[0]!.createdAt)) return setHasOlder(true);
      clearTimeout(importing);
      importing = setTimeout(() => void readImported().catch((e: unknown) => alive && setError(describeError(e).text)), IMPORT_SETTLES_MS);
    };
    // Live changes from the moment the subscription delivers; the history is
    // loaded now, for a quick first paint, and again then, for anything
    // written in between (an agent's reply can finish in that gap).
    const stop = subscribeToThread(
      supabase,
      threadId,
      (m) => {
        if (!alive) return;
        if (m.importKey && !messagesNow.current.some((x) => x.id === m.id)) return imported(m);
        setMessages((list) => settle(list, m));
        markRead.now();
      },
      () => void load(),
      (h) => alive && setHead((prev) => (prev ? { ...prev, pinnedMessage: h.pinnedMessage } : prev)),
    );
    void load();
    const stopBack = connection.onBack(() => void load());
    catchUp.current = () => {
      timers.forEach(clearTimeout);
      timers = CATCH_UP_MS.map((ms) => setTimeout(() => void load(), ms));
    };
    if (catchUpPending.current) {
      catchUpPending.current = false;
      catchUp.current();
    }
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      clearTimeout(importing);
      catchUp.current = null;
      stop();
      stopBack();
    };
  }, [threadId, markRead]);

  /**
   * Loads back to a message older than the ones loaded: everything from it to the oldest, so the chat has no gap.
   * Later loads of the latest merge in and keep these. False when it isn't there to reach; rejects when it can't be read.
   */
  const reach = useCallback(
    async (messageId: string): Promise<boolean> => {
      const have = messagesNow.current;
      if (have.some((m) => m.id === messageId)) return true;
      if (!threadId) return false;
      const older = await listMessagesBackTo(supabase, threadId, messageId, have[0]?.createdAt ?? null);
      // Another chat opened meanwhile: these aren't its messages.
      if (threadNow.current !== threadId || !older?.some((m) => m.id === messageId)) return false;
      setMessages((live) => merge(older, live));
      return true;
    },
    [threadId],
  );

  // Back to `reachBack` once the latest messages are in.
  const loaded = head !== undefined;
  useEffect(() => {
    if (!reachBack || !loaded) return;
    let alive = true;
    reach(reachBack).catch((e: unknown) => alive && setError(describeError(e).text));
    return () => {
      alive = false;
    };
  }, [reach, reachBack, loaded]);

  const loadingOlder = useRef(false);
  const loadOlder = useCallback(() => {
    const oldest = messagesNow.current[0];
    if (!threadId || !oldest || loadingOlder.current) return;
    loadingOlder.current = true;
    listMessages(supabase, threadId, CHAT_PAGE, oldest.createdAt)
      .then((older) => {
        // Another chat opened meanwhile: these aren't its messages.
        if (messagesNow.current[0]?.threadId !== threadId) return;
        setMessages((live) => merge(older, live));
        setHasOlder(older.length >= CHAT_PAGE);
      })
      .catch((e: unknown) => setError(describeError(e).text))
      .finally(() => {
        loadingOlder.current = false;
      });
  }, [threadId]);

  // A reply asked for from a card's screen that never started (writeAboutCard.ts) shows here, where it was awaited.
  useEffect(() => (threadId ? onReplyFailed(threadId, setError) : undefined), [threadId]);

  const expectReply = useCallback(() => {
    if (catchUp.current) catchUp.current();
    else catchUpPending.current = true;
  }, []);

  // Reactions, live (chat-like-whatsapp.md, phase 2): one per person and message.
  const [reactions, setReactions] = useState<Reaction[]>([]);
  useEffect(() => {
    if (!threadId) return;
    let alive = true;
    const put = (r: Reaction, removed: boolean) =>
      setReactions((list) => [...list.filter((x) => !(x.messageId === r.messageId && x.userId === r.userId)), ...(removed ? [] : [r])]);
    const load = () =>
      void listReactions(supabase, threadId)
        .then((rs) => alive && setReactions(rs))
        .catch(() => {});
    // As the messages: loaded now, and again each time the subscription is
    // live (after a dropped connection too), for whatever changed meanwhile.
    const stop = subscribeToReactions(supabase, threadId, (r, removed) => alive && put(r, removed), load);
    load();
    return () => {
      alive = false;
      stop();
    };
  }, [threadId]);

  const engine = useEngine();
  const me = useAuth().session?.user.id ?? null;
  /** What is being sent, one after another, so they arrive in the order they were written. */
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  /**
   * Shows your message at once, marked as being sent, and stores it; resolves once stored. On a failure it leaves
   * the chat and the promise rejects, so the box can give the words back.
   */
  const send = useCallback(
    (body: string, quoted?: string | null): Promise<void> => {
      if (!threadId) return Promise.resolve();
      const now = messagesNow.current;
      const local = sendingMessage(threadId, me, body, quoted ? (now.find((m) => m.id === quoted) ?? null) : null, now[now.length - 1]);
      setMessages((list) => [...list, local]);
      const posted = sending.current.catch(() => {}).then(() => postMessage(supabase, threadId, body, quoted));
      sending.current = posted;
      return posted.then(
        (m) => {
          // Another chat opened meanwhile: this one's message doesn't go in its list.
          if (threadNow.current === threadId) setMessages((list) => addMessage(list.filter((x) => x.id !== local.id), m));
          // The agent's reply arrives through Realtime as it is written.
          if (engine) letAgentAnswer(engine, threadId, setError);
          expectReply();
        },
        (e: unknown) => {
          setMessages((list) => list.filter((x) => x.id !== local.id));
          throw e;
        },
      );
    },
    [threadId, me, engine, expectReply],
  );

  /**
   * Shows `local` at once while `store` stores it (AGENTS.md, «It feels instant»): the stored message takes its
   * place, or it leaves the chat if storing fails, and the promise rejects.
   */
  const showWhile = useCallback(
    async (local: ChatMessage, store: () => Promise<ChatMessage>): Promise<ChatMessage> => {
      setMessages((list) => [...list, local]);
      try {
        const m = await store();
        if (threadNow.current === local.threadId) setMessages((list) => addMessage(list.filter((x) => x.id !== local.id), m));
        expectReply();
        return m;
      } catch (e) {
        setMessages((list) => list.filter((x) => x.id !== local.id));
        throw e;
      }
    },
    [expectReply],
  );
  const quoted = (id: string | null | undefined) => (id ? (messagesNow.current.find((m) => m.id === id) ?? null) : null);
  const last = () => messagesNow.current[messagesNow.current.length - 1];

  /**
   * A photo or a document to this chat (files.ts); the agent answers it as a message. It shows at once, drawn
   * from `localUri` (where it is on the phone) until it is uploaded.
   */
  const sendFile = useCallback(
    async (file: OutgoingFile, localUri?: string) => {
      if (!engine || !threadId) throw new Error('not signed in');
      // On the web the picked file has no uri: drawn from its bytes, let go once the stored one shows.
      const made = !localUri && file.mediaType.startsWith('image/') && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file.data) : null;
      const local = sendingFile(threadId, me, file, localUri ?? made, quoted(file.quote), last());
      try {
        await showWhile(local, () => sendFileToThread(engine, threadId, file));
      } finally {
        if (made) URL.revokeObjectURL(made);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, threadId, me, showWhile],
  );

  /**
   * Changes a message on screen at once, and puts it back as it was if what the server is asked fails. Only if it
   * is still as this left it: Realtime may have brought a later version meanwhile.
   */
  const changeAtOnce = useCallback(async (messageId: string, change: (m: ChatMessage) => ChatMessage, ask: () => Promise<ChatMessage | void>) => {
    const before = messagesNow.current.find((m) => m.id === messageId);
    const after = before ? change(before) : undefined;
    if (after) setMessages((list) => list.map((m) => (m === before ? after : m)));
    try {
      const m = await ask();
      if (m) setMessages((list) => addMessage(list.map((x) => (x === after ? m : x)), m));
    } catch (e) {
      if (before) setMessages((list) => list.map((m) => (m === after ? before : m)));
      throw e;
    }
  }, []);

  /** What a held message offers (MessageMenu): each one at once on screen, and live for everyone through Realtime. */
  const actions = useMemo(
    () => ({
      edit: (messageId: string, body: string) =>
        changeAtOnce(
          messageId,
          (m) => ({ ...m, parts: [...m.parts.filter((p) => p.type !== 'text'), { type: 'text', text: body }], editedAt: new Date().toISOString() }),
          () => editMessage(supabase, messageId, body),
        ),
      remove: (messageId: string) => {
        if (!engine) return Promise.reject(new Error('not signed in'));
        return changeAtOnce(messageId, (m) => ({ ...m, deletedAt: new Date().toISOString() }), () => deleteMessage(engine, messageId));
      },
      react: async (messageId: string, emoji: string | null, me: string) => {
        // At once on screen; the database's answer comes back through Realtime.
        setReactions((list) => [...list.filter((x) => !(x.messageId === messageId && x.userId === me)), ...(emoji ? [{ messageId, userId: me, emoji }] : [])]);
        await reactTo(supabase, messageId, emoji);
      },
      pin: async (messageId: string | null) => {
        if (!threadId) return;
        const before = head?.pinnedMessage ?? null;
        setHead((h) => (h ? { ...h, pinnedMessage: messageId } : h));
        try {
          await pinMessage(supabase, threadId, messageId);
        } catch (e) {
          setHead((h) => (h && h.id === threadId && h.pinnedMessage === messageId ? { ...h, pinnedMessage: before } : h));
          throw e;
        }
      },
      forward: async (messageId: string, agentId: string) => {
        const m = await forwardToAgent(supabase, messageId, agentId);
        if (engine) letAgentAnswer(engine, m.threadId);
        return m.threadId;
      },
    }),
    [threadId, engine, head?.pinnedMessage, changeAtOnce],
  );

  /** Shows a message the engine wrote for the person (a voice note) without waiting for Realtime; its answer is awaited too. */
  const add = useCallback(
    (m: ChatMessage) => {
      setMessages((list) => addMessage(list, m));
      expectReply();
    },
    [expectReply],
  );

  const outgoing = useOutgoing(threadId ? `thread:${threadId}` : null, me, add, setError);
  const readByAll = useReadByAll(threadId, messages.length, onScreen);

  /**
   * Stops the agent's reply being written now («Detener la respuesta»); undefined while none is. The
   * reply comes back ended, with what it had written, at once rather than when Realtime brings it.
   */
  const writingId = writingReply(messages)?.id ?? null;
  const stop = useMemo(
    () =>
      writingId
        ? async () => {
            const m = await stopReply(supabase, writingId);
            // Another chat opened meanwhile: this one's reply doesn't go in its list.
            if (m.threadId === threadNow.current) setMessages((list) => addMessage(list, m));
          }
        : undefined,
    [writingId],
  );

  const shown = useMemo(() => withOutgoing(messages, outgoing), [messages, outgoing]);

  return { head, messages: shown, error, send, add, expectReply, openedAt, readByAll, reactions, actions, sendFile, stop, loadOlder: hasOlder ? loadOlder : undefined, reach };
}

/**
 * Up to when everyone else has read the chat (readByAllUntil), for the blue
 * ticks: asked when the chat opens, when a message arrives, and every 15 s
 * while it is on screen (others' read marks don't come through Realtime).
 */
function useReadByAll(threadId: string | null, count: number, focused: boolean) {
  const [until, setUntil] = useState<string | null>(null);
  useEffect(() => {
    if (!threadId || !focused) return;
    let alive = true;
    const ask = () =>
      void readByAllUntil(supabase, threadId)
        .then((u) => alive && setUntil(u))
        .catch(() => {});
    ask();
    const every = setInterval(ask, 15_000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, [threadId, focused, count]);
  return until;
}

/**
 * Marks a thread read only while the person can see it: the app in the
 * foreground and its screen focused. On Android the Realtime socket stays open
 * in the background, so a reply arriving then would otherwise be marked read
 * and its push closed unseen. What arrived meanwhile is marked when the app
 * comes back, or the screen is focused again. `found()` says the thread exists
 * and may be read (it loaded); `now()` marks it if it is seen.
 */
function useMarkReadWhileSeen(threadId: string | null, hidden: boolean) {
  const focused = useRef(false);
  const found = useRef(false);
  /** The same, as state: what else runs only while the chat is on screen (read ticks). */
  const [onScreen, setOnScreen] = useState(false);

  const api = useMemo(() => {
    const now = () => {
      if (!threadId || !found.current || !focused.current || AppState.currentState !== 'active') return;
      void markThreadRead(supabase, threadId).catch(() => {});
    };
    return {
      now,
      found: () => {
        found.current = true;
        now();
      },
      focus: (on: boolean) => {
        focused.current = on;
        now();
      },
    };
  }, [threadId]);

  // A new thread hasn't loaded yet.
  useEffect(() => {
    found.current = false;
  }, [threadId]);

  useFocusEffect(
    useCallback(() => {
      if (hidden) return;
      api.focus(true);
      setOnScreen(true);
      return () => {
        api.focus(false);
        setOnScreen(false);
      };
    }, [api, hidden]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') api.now();
    });
    return () => sub.remove();
  }, [api]);

  return [api, onScreen] as const;
}

/**
 * Where a link to a thread id opens (a push or a card from before one chat per
 * agent): its agent's chat, or General (general-chat.md). Undefined while
 * loading, null when the person may not read it.
 */
export function useThreadRoute(threadId: string | null) {
  const [route, setRoute] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!threadId) return;
    let alive = true;
    getThread(supabase, threadId)
      .then(async (h) => {
        if (!h) return null;
        if (h.kind === 'general') return '/general';
        // A draft's conversation opens on «Nuevo agente», with its card.
        if (h.kind === 'draft') {
          const d = await getAgentDraftByThread(supabase, h.id);
          return d ? `/nuevo-agente?draft=${d.id}` : null;
        }
        return `/chat/${h.agentId}`;
      })
      .then((r) => alive && setRoute(r))
      .catch(() => alive && setRoute(null));
    return () => {
      alive = false;
    };
  }, [threadId]);
  return route;
}

/** A short-lived link to play a voice note. */
export const voiceNoteLink = (path: string) => voiceNoteUrl(supabase, path);

/**
 * Asks the thread's agent to answer, without waiting: the reply arrives in the
 * thread live. Only a failure to reach the engine is reported.
 */
export function letAgentAnswer(engine: EngineAccess, threadId: string, onError?: (e: string) => void) {
  askAgent(engine, threadId).catch(() => onError?.('El agente no ha podido contestar ahora. Prueba de nuevo en un momento.'));
}

/**
 * An agent's one chat, live, shared by everyone who may see the agent
 * (group-chat-per-agent.md), with what the agent did on its own in it too. The
 * first message opens the chat; `send` writes in it and asks the agent to answer.
 */
export function useAgentChat(orgId: string | null, agentId: string | null, reachBack?: string, hidden = false) {
  const fetch = useCallback(() => listThreads(supabase, orgId!, agentId!), [orgId, agentId]);
  const { data: threads, loading, reload } = useCached<ChatThread[]>(orgId && agentId ? `threads:${orgId}:${agentId}` : null, orgId && agentId ? fetch : null, []);
  const [opened, setOpened] = useState<string | null>(null);
  const chatId = threads[0]?.id ?? opened;
  const chat = useThread(chatId, reachBack, hidden);
  const engine = useEngine();
  const me = useAuth().session?.user.id ?? null;
  const [error, setError] = useState<string | null>(null);
  /** The first message, on screen while chat_with opens the chat with it. */
  const [first, setFirst] = useState<ChatMessage | null>(null);
  // Written to this agent on another screen (a card, Cerebro): it may open the chat.
  const arrived = useCallback(
    (m: ChatMessage) => {
      chat.add(m);
      setOpened((o) => o ?? m.threadId);
    },
    [chat.add],
  );
  const outgoing = useOutgoing(agentId ? `agent:${agentId}` : null, me, arrived, setError);

  const send = useCallback(
    async (body: string, quoted?: string | null) => {
      if (chatId) return chat.send(body, quoted);
      if (!agentId) return;
      const local = sendingMessage('', me, body, null, undefined);
      setFirst(local);
      try {
        const m = await chatWith(supabase, agentId, body);
        chat.add(m);
        setOpened(m.threadId);
        if (engine) letAgentAnswer(engine, m.threadId, setError);
      } finally {
        setFirst((f) => (f === local ? null : f));
      }
    },
    [chatId, chat.send, chat.add, agentId, engine, me],
  );

  const dest = agentId ? (`agent:${agentId}` as const) : null;
  const messages = useWithQueued(dest, chatId, me, chat.messages, arrived);

  /**
   * A voice note (voice.md): shown at once and on its way until the engine stores it, opening the chat with the first
   * one (sendQueue.ts); then it is transcribed and the agent answers, both arriving live. A failed transcript shows on
   * the note itself.
   */
  const sendVoice = useCallback(
    async (note: RecordedNote, mentions: string[] = [], quote?: string | null) => {
      if (!me || !dest) throw new Error('not signed in');
      await enqueueNote(me, dest, note, { mentions, quote: quoteIn(chat.messages, quote) });
    },
    [me, dest, chat.messages],
  );

  const retryTranscript = useCallback(
    async (messageId: string) => {
      if (!engine) throw new Error('not signed in');
      await transcribeVoiceNote(engine, messageId);
    },
    [engine],
  );

  return {
    chatId,
    // Until its messages are in (or the phone's copy of them, or the first one being sent), not the empty chat's welcome.
    loading: !first && !outgoing.length && messages === chat.messages && ((loading && threads.length === 0) || (chatId !== null && chat.head === undefined && chat.messages.length === 0)),
    messages: withOutgoing(first && !chatId ? [first] : messages, outgoing),
    openedAt: chat.openedAt,
    readByAll: chat.readByAll,
    reactions: chat.reactions,
    actions: chat.actions,
    pinned: chat.head?.pinnedMessage ?? null,
    sendFile: chat.sendFile,
    stop: chat.stop,
    loadOlder: chat.loadOlder,
    reach: chat.reach,
    error: error ?? chat.error,
    send,
    sendVoice,
    retryTranscript,
    reload,
  };
}

/**
 * General, the people's chat (general-chat.md), live: everyone in the
 * organisation reads and writes it, mostly by voice notes. Nobody answers
 * unless a message @mentions an agent: the engine decides, as in any chat.
 * A voice note goes with the agents tagged before recording it (decision 6).
 */
export function useGeneralChat(orgId: string | null) {
  const fetch = useCallback(async () => (await listThreads(supabase, orgId!)).find((t) => t.kind === 'general') ?? null, [orgId]);
  const { data: general, loading } = useCached<ChatThread | null>(orgId ? `general:${orgId}` : null, orgId ? fetch : null, null);
  const chatId = general?.id ?? null;
  const chat = useThread(chatId);
  const engine = useEngine();

  const me = useAuth().session?.user.id ?? null;
  const dest = chatId ? (`thread:${chatId}` as const) : null;
  const messages = useWithQueued(dest, chatId, me, chat.messages, chat.add);

  const sendVoice = useCallback(
    async (note: RecordedNote, mentions: string[], quote?: string | null) => {
      if (!me || !dest) throw new Error('not signed in');
      await enqueueNote(me, dest, note, { mentions, quote: quoteIn(chat.messages, quote) });
    },
    [me, dest, chat.messages],
  );

  const retryTranscript = useCallback(
    async (messageId: string) => {
      if (!engine) throw new Error('not signed in');
      await transcribeVoiceNote(engine, messageId);
    },
    [engine],
  );

  return {
    chatId,
    loading: (loading && !general) || (chatId !== null && chat.head === undefined),
    missing: !loading && general === null,
    messages,
    openedAt: chat.openedAt,
    readByAll: chat.readByAll,
    reactions: chat.reactions,
    actions: chat.actions,
    pinned: chat.head?.pinnedMessage ?? null,
    sendFile: chat.sendFile,
    stop: chat.stop,
    loadOlder: chat.loadOlder,
    reach: chat.reach,
    error: chat.error,
    send: chat.send,
    sendVoice,
    retryTranscript,
  };
}

/**
 * A draft's conversation with the main agent (agent-builder.md), live, by its id: only the
 * organisation's owners read and write it. As General, a voice note goes to the chat by its id.
 */
export function useDraftChat(threadId: string | null) {
  const chat = useThread(threadId);
  const engine = useEngine();

  const me = useAuth().session?.user.id ?? null;
  const dest = threadId ? (`thread:${threadId}` as const) : null;
  const messages = useWithQueued(dest, threadId, me, chat.messages, chat.add);

  const sendVoice = useCallback(
    async (note: RecordedNote, quote?: string | null) => {
      if (!me || !dest) throw new Error('not signed in');
      await enqueueNote(me, dest, note, { quote: quoteIn(chat.messages, quote) });
    },
    [me, dest, chat.messages],
  );

  const retryTranscript = useCallback(
    async (messageId: string) => {
      if (!engine) throw new Error('not signed in');
      await transcribeVoiceNote(engine, messageId);
    },
    [engine],
  );

  return {
    loading: threadId !== null && chat.head === undefined,
    messages,
    openedAt: chat.openedAt,
    readByAll: chat.readByAll,
    reactions: chat.reactions,
    actions: chat.actions,
    pinned: chat.head?.pinnedMessage ?? null,
    sendFile: chat.sendFile,
    stop: chat.stop,
    error: chat.error,
    send: chat.send,
    expectReply: chat.expectReply,
    sendVoice,
    retryTranscript,
  };
}

/**
 * «Está escribiendo…» (chat-like-whatsapp.md, phase 4): who else is typing or
 * recording in the chat, and `say` to tell them, at most every 2 s.
 */
export function useTyping(threadId: string | null, me: { userId: string; name: string } | null) {
  const [others, setOthers] = useState<Typing[]>([]);
  const channel = useRef<{ say: (k: Typing['kind']) => void; leave: () => void } | null>(null);
  const last = useRef(0);
  useEffect(() => {
    if (!threadId || !me) return;
    const joined = joinTyping(supabase, threadId, me, setOthers);
    channel.current = joined;
    return () => {
      joined.leave();
      channel.current = null;
      setOthers([]);
    };
  }, [threadId, me?.userId, me?.name]);
  const say = useCallback((kind: Typing['kind']) => {
    if (Date.now() - last.current < 2000) return;
    last.current = Date.now();
    channel.current?.say(kind);
  }, []);
  return { others, say };
}
