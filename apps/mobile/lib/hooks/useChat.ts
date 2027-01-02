import { describeError, saysNoConnection } from '@ghostaff/shared';
import { type AgentLevel, type ChatMember, type ChatMessage, type ChatThread, isUndoneAnswer, isVoicePart, type MessagePart, messageText, type OrgMember, quotePart, type Reaction, type ReportReason } from '@ghostaff/shared';
import type { Typing } from '@ghostaff/shared/services';
import {
  askAgent,
  CHAT_PAGE,
  deleteMessage,
  editMessage,
  forwardToAgent,
  joinTyping,
  listReactions,
  pinMessage,
  reactTo,
  reportMessage,
  subscribeToReactions,
  type EngineAccess,
  getAgentDraftByThread,
  getMessage,
  getThread,
  listChatMembers,
  listMembers,
  listMessages,
  listMessagesBackTo,
  listThreads,
  myAgentLevels,
  myReadMark,
  readByAllUntil,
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
import type { ReadyFile } from '../attach';
import { SENDING } from '../chat';
import { connection } from '../connection';
import { onReplyFailed, REPLY_FAILED } from '../replyFailures';
import { type Destination, enqueueFiles, enqueueNote, enqueueWords, knowAgentChat, localUriOf, onStored, type QueuedItem, queuedItems, subscribeToQueue } from '../sendQueue';
import { onForget, peekCache, readCache, useCached, writeCache } from '../cache';
import { markChatRead } from '../push/markRead';
import { supabase } from '../supabase';
import { useEngine } from './useConnections';
import type { RecordedNote } from './useVoiceNote';

// The team chat's data for the screens (docs/plans/ongoing/team-chat.md). All
// of it goes through @ghostaff/shared/services; row-level security decides what
// each person gets.


/** The agents' chats the person may see in the organisation, newest first; with `agentId`, that agent's. */
export function useThreads(orgId: string | null, agentId?: string) {
  const fetch = useCallback(() => listThreads(supabase, orgId!, agentId), [orgId, agentId]);
  const { data, ...rest } = useCached<ChatThread[]>(orgId ? chatRows(orgId, agentId) : null, orgId ? fetch : null, []);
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
 * Whether `next` changes what `prev` shows. The same message read again doesn't: `prev` stays, the very object, and
 * the chat doesn't draw it again (chatRedraws.test.tsx).
 */
const replaces = (prev: ChatMessage, next: ChatMessage) => isNewer(prev, next) && JSON.stringify(prev) !== JSON.stringify(next);

/**
 * In the order they were written. Not localeCompare: the database writes a whole second without its fraction, and
 * the alphabet has «10:00:00.001+00:00» before «10:00:00+00:00». Each date is read once: it is slow on a phone.
 */
function inOrder(list: ChatMessage[]): ChatMessage[] {
  return list
    .map((m) => ({ m, at: Date.parse(m.createdAt) }))
    .sort((a, b) => a.at - b.at || (a.m.createdAt < b.m.createdAt ? -1 : a.m.createdAt > b.m.createdAt ? 1 : 0))
    .map(({ m }) => m);
}

/**
 * Adds a message, or its later version (it arrives from post_message, from the
 * history and from Realtime, and an agent's reply arrives many times as it grows).
 */
export function addMessage(list: ChatMessage[], m: ChatMessage): ChatMessage[] {
  const i = list.findIndex((x) => x.id === m.id);
  if (i >= 0) {
    const prev = list[i];
    if (!prev || !replaces(prev, m)) return list;
    const next = list.slice();
    next[i] = m;
    return next;
  }
  // Realtime may deliver out of order; keep them in the order they were written.
  return inOrder([...list, m]);
}

/** What a queued item will hold once stored, drawn from the device meanwhile. */
function queuedParts(item: QueuedItem): MessagePart[] {
  const quote: MessagePart[] = item.quote ? [item.quote.part] : [];
  if (item.kind === 'voice')
    return [...quote, { type: 'voice', path: `${SENDING}${item.id}`, mediaType: item.mimeType, durationMs: item.durationMs, transcription: 'pending', waveform: item.waveform }];
  if (item.kind === 'file') {
    const size = item.width && item.height ? { width: item.width, height: item.height } : {};
    const doc = { type: 'document', path: localUriOf(item) ?? `${SENDING}${item.id}`, mediaType: item.mediaType, name: item.name, size: item.size, ...size };
    return [...quote, doc, ...(item.caption ? [{ type: 'text', text: item.caption }] : [])];
  }
  const { about } = item;
  if (about && 'decisionId' in about) quote.push({ type: 'decision_quote', decisionId: about.decisionId, question: about.question });
  if (about && 'proposal' in about) quote.push({ type: 'proposal_quote', agentId: item.dest.slice('agent:'.length), title: about.proposal });
  return [...quote, { type: 'text', text: item.body }];
}

/** What is on its way as it will show once stored; `failed` when it won't go by itself. Last in the chat, whatever this phone's clock says. */
export function queuedMessage(item: QueuedItem, threadId: string, after: ChatMessage | undefined): ChatMessage {
  const last = after ? Date.parse(after.createdAt) + 1 : 0;
  return {
    id: `${SENDING}${item.id}`,
    threadId,
    authorKind: 'person',
    authorUserId: item.owner,
    authorAgentId: null,
    authorName: '',
    parts: queuedParts(item),
    state: item.state === 'failed' ? 'failed' : 'done',
    steps: [],
    createdAt: new Date(Math.max(Date.parse(item.at), last)).toISOString(),
  };
}

const NOT_SIGNED_IN = 'No hay sesión: vuelve a entrar.';

/**
 * Sending to a chat (sendQueue.ts): `messages` with what is on its way after them, and how to send. Each send shows at
 * once and goes by itself until it is stored, when `stored` is told; it only rejects when nothing was sent. One the
 * chat already has, by its id, isn't shown twice: Realtime may bring it before the answer comes.
 */
function useSending(dest: Destination | null, threadId: string | null, messages: ChatMessage[], stored: (m: ChatMessage) => void) {
  const me = useAuth().session?.user.id ?? null;
  const queue = useSyncExternalStore(subscribeToQueue, queuedItems, queuedItems);
  // An agent's chat may be written to by its own id too, before it was known whose it is (a card's words).
  const byThread = threadId ? (`thread:${threadId}` as const) : null;
  const on = useRef(stored);
  on.current = stored;
  useEffect(() => {
    const stops = [...new Set([dest, byThread])].map((d) => (d ? onStored(d, (m) => on.current(m)) : () => {}));
    return () => stops.forEach((stop) => stop());
  }, [dest, byThread]);
  const shown = useMemo(() => {
    const waiting = queue.filter((n) => (n.dest === dest || n.dest === byThread) && n.owner === me && !messages.some((m) => m.id === n.id));
    return waiting.reduce((list, n) => [...list, queuedMessage(n, threadId ?? '', list[list.length - 1])], messages);
  }, [queue, dest, byThread, threadId, me, messages]);

  const now = useRef(messages);
  now.current = messages;
  const sends = useMemo(() => {
    const to = () => {
      if (!me || !dest) throw new Error(NOT_SIGNED_IN);
      return [me, dest] as const;
    };
    /** What is quoted, of the messages on screen. */
    const quoteOf = (id: string | null | undefined) => {
      const quoted = id ? now.current.find((m) => m.id === id) : undefined;
      return quoted ? { id: quoted.id, part: quotePart(quoted) } : null;
    };
    return {
      send: async (body: string, quoted?: string | null) => enqueueWords(...to(), body, { quote: quoteOf(quoted) }),
      sendFiles: async (files: ReadyFile[], caption: string, quoted?: string | null) => enqueueFiles(...to(), files, { caption, quote: quoteOf(quoted) }),
      sendVoice: async (note: RecordedNote, mentions: string[] = [], quoted?: string | null) => enqueueNote(...to(), note, { mentions, quote: quoteOf(quoted) }),
    };
  }, [me, dest]);
  return { messages: shown, ...sends };
}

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

/**
 * How many of the latest messages the chat reads again when little can have changed: on a live connection, and in
 * each catch-up. A whole CHAT_PAGE each time was most of what a long chat downloaded.
 */
const LATEST_MESSAGES = 40;

/** How long an import (chat-import.md) is quiet before the chat reads again what it brought: it writes hundreds a second. */
const IMPORT_SETTLES_MS = 2_000;

/**
 * How many of a chat's latest messages stay on the phone, so it opens with them at once (cache.ts). The list opens with
 * as many: the rest of the first page would go in front of them, and it would mount its rows twice.
 */
const KEPT_MESSAGES = 40;
/** A chat's messages are written to the phone this long after they last changed: a reply being written changes many times. */
const KEEP_AFTER_MS = 1_000;
const keptMessages = (threadId: string) => `messages:${threadId}`;
const keptHead = (threadId: string) => `head:${threadId}`;

/** By chat, what changed in it and isn't on the phone yet: written when the chat is left too. Forgotten with the rest on sign-out. */
const unwritten = new Map<string, ChatMessage[]>();
onForget(() => unwritten.clear());
function keepUnwritten(threadId: string): void {
  const ms = unwritten.get(threadId);
  unwritten.delete(threadId);
  if (ms) writeCache(keptMessages(threadId), ms);
}

const chatRows = (orgId: string, agentId = '') => `threads:${orgId}:${agentId}`;

/**
 * Brings to memory what the phone keeps of these chats, so opening one shows it in its first frame (useTeam.ts).
 * One read after another, until `wanted` says no; the network isn't asked.
 */
export async function warmChats(orgId: string, threads: ChatThread[], wanted: () => boolean): Promise<void> {
  const row = (t: ChatThread) => (t.agentId ? chatRows(orgId, t.agentId) : `general:${orgId}`);
  for (const key of [`levels:${orgId}`, ...threads.flatMap((t) => [row(t), keptHead(t.id), keptMessages(t.id)])]) {
    if (!wanted()) return;
    if (peekCache(key) === undefined) await readCache(key);
  }
}

/** A read of a chat's messages; `more`: there may be older ones. Undefined when it says nothing of that. */
interface Read {
  ms: ChatMessage[];
  more?: boolean;
}

const writtenAt = (m: ChatMessage) => Date.parse(m.createdAt);

/** Loaded before a message the chat goes back to, itself included: more than a screen, so the list isn't at its start, asking for more, as it lands. */
const ABOVE_TARGET = 30;

/** Two stretches of a chat as one, each message once, in its later version, in the order they were written. `live` itself when `more` changes nothing. */
export function merge(more: ChatMessage[], live: ChatMessage[]): ChatMessage[] {
  const all = new Map(live.map((m) => [m.id, m]));
  let changed = false;
  for (const m of more) {
    const shown = all.get(m.id);
    if (shown && !replaces(shown, m)) continue;
    all.set(m.id, m);
    changed = true;
  }
  return changed ? inOrder([...all.values()]) : live;
}

/**
 * One thread, live: its messages, new ones as anyone writes them, marked read
 * while the person can see it. What the person sends goes apart (useSending).
 * `expectReply` reads the messages again a few times (CATCH_UP_MS); for a thread
 * that isn't open yet, once it is. With `reachBack`, a message older than the
 * latest ones it loads (a card's «Ver en el chat», card-screen.md), it loads
 * back to that message too. `loadOlder` loads the page before the oldest one
 * loaded; undefined while there is none. `hidden`: its screen is up but shows something else, so nothing is read.
 */
export function useThread(threadId: string | null, reachBack?: string, hidden = false) {
  // What this session already has of the chat, in the first frame; what only the phone has comes in the effect below.
  const keptNow = () => (threadId ? peekCache<ChatMessage[]>(keptMessages(threadId)) : undefined) ?? [];
  const headNow = () => (threadId ? peekCache<ThreadHead>(keptHead(threadId)) : undefined);
  const [head, setHead] = useState<ThreadHead | null | undefined>(headNow);
  const [messages, setMessages] = useState<ChatMessage[]>(keptNow);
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
  const goingTo = useRef(reachBack);
  goingTo.current = reachBack;
  const [hasOlder, setHasOlder] = useState(false);
  const hasOlderNow = useRef(hasOlder);
  hasOlderNow.current = hasOlder;
  /** The chat the database has answered for: only then is what is on screen kept on the phone. */
  const [fresh, setFresh] = useState<string | null>(null);
  /** The messages read with the ones on screen and older than `start`, when those begin: they go in the list as the person scrolls up, at once. `more`: there may be older ones. */
  const held = useRef<{ ms: ChatMessage[]; start: number; more: boolean } | null>(null);
  /** Messages may be missing in the middle of the ones on screen, until they are read again: not kept like that. */
  const mayLack = useRef(false);
  /** The oldest message loaded by going back to one before the database had answered: all since it is on screen. */
  const wentBack = useRef<string | null>(null);
  /** Reads of older messages on their way, and what changed meanwhile in ones not in the list: the read may bring them as they were. */
  const reading = useRef({ reads: 0, changed: new Map<string, ChatMessage>() });
  const whileReading = useCallback(async <T,>(read: (asNow: (ms: ChatMessage[]) => ChatMessage[]) => Promise<T>): Promise<T> => {
    const r = reading.current;
    r.reads++;
    try {
      return await read((ms) => merge(ms.flatMap((m) => r.changed.get(m.id) ?? []), ms));
    } finally {
      if (--r.reads === 0) r.changed.clear();
    }
  }, []);
  const [pinnedOlder, setPinnedOlder] = useState<ChatMessage | null>(null);

  // Another chat: nothing of the one before, not even for a frame. The message that opened this one stays.
  const [shownFor, setShownFor] = useState(threadId);
  if (shownFor !== threadId) {
    setShownFor(threadId);
    const own = messages.filter((m) => m.threadId === threadId);
    setMessages(own.length ? own : keptNow());
    setHead(headNow());
    setHasOlder(false);
    setOpenedAt(undefined);
    setError(null);
  }

  useEffect(() => {
    if (!threadId || fresh !== threadId || mayLack.current) return;
    const ms = messages.filter((m) => m.threadId === threadId);
    if (!ms.length) return;
    unwritten.set(threadId, ms.slice(-KEPT_MESSAGES));
    const t = setTimeout(() => keepUnwritten(threadId), KEEP_AFTER_MS);
    return () => clearTimeout(t);
  }, [threadId, fresh, messages]);
  // A chat left before that is kept as it was left.
  useEffect(() => (threadId ? () => keepUnwritten(threadId) : undefined), [threadId]);

  useEffect(() => {
    if (!threadId) return;
    let alive = true;
    let timers: ReturnType<typeof setTimeout>[] = [];
    let importing: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    mayLack.current = false;
    held.current = null;
    wentBack.current = null;
    // What the phone kept of this chat, shown until the database answers; then whatever of it is gone by that answer goes.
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
    // Each time messages may have been missed, reading back to the ones on screen is owed until a read asked for since has come.
    let owed = 1;
    let paid = 0;
    let dropped = false;
    const latest = async (limit: number): Promise<Read> => {
      const ms = await listMessages(supabase, threadId, limit);
      return { ms, more: ms.length >= limit };
    };
    /**
     * Where, in the first page, the list begins: at its latest, or further back for the ones the phone kept to stay, for
     * «N mensajes sin leer» to count them all, for a reply still being written, or for the message the chat goes or went to.
     */
    const listFrom = (ms: ChatMessage[], readUntil: string | null): number => {
      const latestFrom = Math.max(0, ms.length - KEPT_MESSAGES);
      const onScreen = new Set(messagesNow.current.map((m) => m.id));
      if (goingTo.current && !onScreen.has(goingTo.current)) return 0;
      const shown = ms.findIndex((m) => onScreen.has(m.id));
      const near = shown >= 0 && shown >= latestFrom - KEPT_MESSAGES ? shown : latestFrom;
      const unread = readUntil ? ms.findIndex((m) => writtenAt(m) > Date.parse(readUntil)) : -1;
      const working = ms.findIndex((m) => m.authorKind === 'agent' && m.state === 'working');
      return Math.min(latestFrom, near, ...[unread, working, wentTo(ms)].filter((i) => i >= 0));
    };
    /** Where, in the first page, what was gone back to begins: at its start when it is further back, with no gap. -1 when it isn't so. */
    const wentTo = (ms: ChatMessage[]): number => {
      if (!wentBack.current) return -1;
      const at = ms.findIndex((m) => m.id === wentBack.current);
      return at < 0 && ms[0] && messagesNow.current.some((m) => m.id === ms[0]!.id) ? 0 : at;
    };
    /** All since the oldest it has, however many were missed; of a chat read far back, since the last page of it. */
    const back = async (): Promise<Read> => {
      const oldest = [...(held.current?.ms ?? []), ...messagesNow.current].slice(-CHAT_PAGE)[0];
      const ms = oldest && (await listMessagesBackTo(supabase, threadId, oldest.id, null));
      return ms ? { ms } : latest(CHAT_PAGE);
    };
    const load = (missed = false): Promise<void> => {
      const paying = owed;
      const all = missed || paid < owed;
      const goesBack = missed || (all && !first);
      return Promise.all([getThread(supabase, threadId), goesBack ? back() : latest(all ? CHAT_PAGE : LATEST_MESSAGES), mark])
        .then(([h, { ms, more }, m]) => {
          if (!alive) return;
          const oldest = ms[0];
          const has = (x: ChatMessage) => x.id === oldest!.id;
          // Only when the oldest of the latest is among the ones it has is nothing missing before it: a newer one may have come live.
          const joins = !more || messagesNow.current.some(has) || !!held.current?.ms.some(has);
          if (!goesBack && !joins && !first) return load(true);
          if (all) paid = Math.max(paid, paying);
          mayLack.current = dropped || paid < owed;
          if (mark) {
            setOpenedAt(m ?? null);
            mark = null;
          }
          setHead(h);
          let show = ms;
          if (first) {
            const from = listFrom(ms, m ?? null);
            show = ms.slice(from);
            const waiting = ms.slice(0, from);
            const waits = new Set(waiting.map((x) => x.id));
            // One of these may have changed live before this answer.
            held.current = from > 0 ? { ms: merge(messagesNow.current.filter((x) => waits.has(x.id)), waiting), start: writtenAt(ms[from]!), more: !!more } : null;
            setHasOlder(from > 0 || !!more);
            // What the phone kept and isn't among these is gone, or waits with the older ones. So does one from before
            // them that changed live, alone; not all those since a message gone back to.
            const read = new Set(show.map((x) => x.id));
            const start = show[0] ? writtenAt(show[0]) : -Infinity;
            const further = wentTo(ms) === 0;
            const stays = (x: ChatMessage) => read.has(x.id) || (writtenAt(x) < start ? further : !kept.has(x.id));
            setMessages((live) => merge(show, live.every(stays) ? live : live.filter(stays)));
          } else if (joins) {
            const waiting = held.current;
            if (waiting) {
              const ids = new Set(waiting.ms.map((x) => x.id));
              const waits = (x: ChatMessage) => ids.has(x.id) || writtenAt(x) < waiting.start;
              show = ms.filter((x) => !waits(x));
              held.current = { ...waiting, ms: merge(ms.filter(waits), waiting.ms) };
            }
            setPinnedOlder((p) => (p ? (merge(ms.filter((x) => x.id === p.id), [p])[0] ?? p) : p));
            setMessages((live) => merge(show, live));
          } else {
            // The oldest it had is gone, so some may be missing before these: from these on.
            held.current = null;
            setMessages((live) => merge(ms, live.filter((x) => writtenAt(x) >= writtenAt(oldest!))));
            setHasOlder(true);
          }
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
    };
    // An import in progress: not one message at a time, but what it brought to the stretch on screen, once it settles.
    const readImported = async () => {
      const oldest = messagesNow.current[0];
      const short = !oldest || (!hasOlderNow.current && messagesNow.current.length < CHAT_PAGE);
      const ms = short ? await listMessages(supabase, threadId) : ((await listMessagesBackTo(supabase, threadId, oldest.id, null)) ?? []);
      if (!alive) return;
      const gap = short && ms.length >= CHAT_PAGE;
      // A short chat may now have more than a page between its old messages and its new ones: from the page on, no gap.
      setMessages((live) => merge(ms, gap ? live.filter((m) => m.createdAt >= ms[0]!.createdAt) : live));
      if (gap) setHasOlder(true);
    };
    const imported = (m: ChatMessage) => {
      const now = messagesNow.current;
      const oldest = now[0];
      if (oldest && now.length >= CHAT_PAGE && writtenAt(m) < writtenAt(oldest)) return setHasOlder(true);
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
        const shown = messagesNow.current.some((x) => x.id === m.id);
        const oldest = messagesNow.current[0];
        setPinnedOlder((p) => (p?.id === m.id ? addMessage([p], m)[0]! : p));
        if (!shown && hasOlderNow.current && oldest && writtenAt(m) < writtenAt(oldest)) {
          // A change to one not in the list yet: alone, it would leave a gap after it. It waits there, or comes with its page.
          const waits = held.current;
          if (waits?.ms.some((x) => x.id === m.id)) held.current = { ...waits, ms: addMessage(waits.ms, m) };
          else if (waits?.ms[0] && writtenAt(m) < writtenAt(waits.ms[0])) held.current = { ...waits, more: true };
          else held.current = null;
          if (reading.current.reads > 0) reading.current.changed.set(m.id, m);
          // Its page may be going in the list right now.
          setMessages((list) => (list.some((x) => x.id === m.id) ? addMessage(list, m) : list));
          return;
        }
        if (m.importKey && !shown) return imported(m);
        setMessages((list) => addMessage(list, m));
        // Not at each piece of a reply being written: it is marked as it starts and as it ends.
        if (!shown || m.state !== 'working') markRead.now();
      },
      () => {
        if (dropped) owed++;
        dropped = false;
        void load();
      },
      (h) => alive && setHead((prev) => (prev ? { ...prev, pinnedMessage: h.pinnedMessage } : prev)),
      () => {
        dropped = true;
        mayLack.current = true;
      },
    );
    void load();
    const stopBack = connection.onBack(() => {
      // Whatever couldn't be read, older messages included: that nothing answered is over.
      setError((e) => (e && saysNoConnection(e) ? null : e));
      owed++;
      mayLack.current = true;
      void load();
    });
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

  /** Puts in the list the older messages read with it; false when none wait. */
  const showHeld = useCallback(() => {
    const waiting = held.current;
    if (!waiting) return false;
    held.current = null;
    setMessages((live) => merge(waiting.ms, live));
    setHasOlder(waiting.more);
    return true;
  }, []);

  /**
   * Loads back to a message older than the ones loaded: everything from a little before it to the oldest, so the chat has no gap.
   * Later loads of the latest merge in and keep these. False when it isn't there to reach; rejects when it can't be read.
   */
  const reach = useCallback(
    async (messageId: string): Promise<boolean> => {
      const have = messagesNow.current;
      if (have.some((m) => m.id === messageId)) return true;
      if (!threadId) return false;
      if (held.current?.ms.some((m) => m.id === messageId)) return showHeld();
      return whileReading(async (asNow) => {
        const older = await listMessagesBackTo(supabase, threadId, messageId, have[0]?.createdAt ?? null);
        // Another chat opened meanwhile: these aren't its messages.
        const target = older?.find((m) => m.id === messageId);
        if (threadNow.current !== threadId || !older || !target) return false;
        const above = await listMessages(supabase, threadId, ABOVE_TARGET, target.createdAt);
        if (threadNow.current !== threadId) return false;
        // What was the oldest is gone, dropped as the database first answered: read up to the one that is now.
        if (have[0] && !messagesNow.current.some((m) => m.id === have[0]!.id)) return reach(messageId);
        held.current = null;
        const back = asNow(merge(above, older));
        wentBack.current = back[0]!.id;
        setMessages((live) => merge(back, live));
        if (above.length < ABOVE_TARGET) setHasOlder(false);
        return true;
      });
    },
    [threadId, showHeld, whileReading],
  );

  // Back to `reachBack` once the latest messages are in: what the phone kept may go as they come.
  const loaded = fresh === threadId;
  useEffect(() => {
    if (!reachBack || !loaded) return;
    let alive = true;
    reach(reachBack).catch((e: unknown) => alive && setError(describeError(e).text));
    return () => {
      alive = false;
    };
  }, [reach, reachBack, loaded]);

  // The pinned message, when it is older than the ones loaded: its bar shows it without loading the chat back to it.
  const pinned = head?.pinnedMessage ?? null;
  const pinnedAway = fresh === threadId && !!pinned && !messages.some((m) => m.id === pinned) ? pinned : null;
  useEffect(() => {
    if (!threadId || !pinnedAway) return setPinnedOlder(null);
    const waiting = held.current?.ms.find((m) => m.id === pinnedAway);
    if (waiting) return setPinnedOlder(waiting);
    let alive = true;
    const read = () =>
      void getMessage(supabase, threadId, pinnedAway).then(
        (m) => alive && setPinnedOlder(m),
        (e: unknown) => alive && setError(describeError(e).text),
      );
    read();
    const stopBack = connection.onBack(read);
    return () => {
      alive = false;
      stopBack();
    };
  }, [threadId, pinnedAway]);

  const loadingOlder = useRef(false);
  const loadOlder = useCallback(() => {
    const oldest = messagesNow.current[0];
    if (!threadId || !oldest || loadingOlder.current) return;
    if (showHeld()) return;
    loadingOlder.current = true;
    whileReading(async (asNow) => {
      const older = await listMessages(supabase, threadId, CHAT_PAGE, oldest.createdAt);
      // Another chat opened meanwhile, or this one begins elsewhere now: these don't go before what it shows.
      if (!messagesNow.current.some((m) => m.id === oldest.id)) return;
      const page = asNow(older);
      setMessages((live) => merge(page, live));
      setHasOlder(older.length >= CHAT_PAGE);
    })
      .catch((e: unknown) => setError(describeError(e).text))
      .finally(() => {
        loadingOlder.current = false;
      });
  }, [threadId, showHeld, whileReading]);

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
      report: (messageId: string, why: ReportReason) => reportMessage(supabase, messageId, why),
    }),
    [threadId, engine, head?.pinnedMessage, changeAtOnce],
  );

  /** Shows a message just stored for the person without waiting for Realtime; its answer is awaited too. */
  const add = useCallback(
    (m: ChatMessage) => {
      setMessages((list) => addMessage(list, m));
      expectReply();
    },
    [expectReply],
  );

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

  // An answer taken back leaves the chat, as if never said.
  const shown = useMemo(() => (messages.some(isUndoneAnswer) ? messages.filter((m) => !isUndoneAnswer(m)) : messages), [messages]);

  return { head, messages: shown, error, pinnedOlder, add, expectReply, openedAt, readByAll, reactions, actions, stop, loadOlder: hasOlder ? loadOlder : undefined, reach };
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
  const engine = useEngine();
  const focused = useRef(false);
  const found = useRef(false);
  /** The same, as state: what else runs only while the chat is on screen (read ticks). */
  const [onScreen, setOnScreen] = useState(false);

  const api = useMemo(() => {
    const now = () => {
      if (!threadId || !found.current || !focused.current || AppState.currentState !== 'active') return;
      void markChatRead(engine, threadId);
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
  }, [threadId, engine]);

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
  askAgent(engine, threadId).catch(() => onError?.(REPLY_FAILED));
}

/**
 * The id of an agent's chat as the organisation's kept list of chats has it (Equipo's), before the agent's own row is
 * read. Null when that list lacks it, which doesn't mean there is none; undefined until the phone has been looked at.
 */
function useKeptChatId(orgId: string | null, agentId: string | null): string | null | undefined {
  const key = orgId && agentId ? chatRows(orgId) : null;
  const [lookedFor, setLookedFor] = useState<string | null>(null);
  const list = key ? peekCache<ChatThread[]>(key) : undefined;
  const known = !key || list !== undefined;
  useEffect(() => {
    if (known) return;
    let alive = true;
    void readCache(key).then(() => alive && setLookedFor(key));
    return () => {
      alive = false;
    };
  }, [key, known]);
  if (!known && lookedFor !== key) return undefined;
  return list?.find((t) => t.kind === 'agent' && t.agentId === agentId)?.id ?? null;
}

/**
 * An agent's one chat, live, shared by everyone who may see the agent
 * (group-chat-per-agent.md), with what the agent did on its own in it too. The
 * first message, of whatever kind, opens the chat; the agent is asked to answer each.
 */
export function useAgentChat(orgId: string | null, agentId: string | null, reachBack?: string, hidden = false) {
  const fetch = useCallback(() => listThreads(supabase, orgId!, agentId!), [orgId, agentId]);
  const { data: threads, ready, answered, reload } = useCached<ChatThread[]>(orgId && agentId ? chatRows(orgId, agentId) : null, orgId && agentId ? fetch : null, []);
  const [opened, setOpened] = useState<{ agentId: string | null; chatId: string } | null>(null);
  const kept = useKeptChatId(orgId, agentId);
  // The list's id lets the messages be asked for without waiting for the agent's row, which rules once it is read, even when it is none.
  const chatId = threads.find((t) => t.agentId === agentId)?.id ?? (opened?.agentId === agentId ? opened.chatId : null) ?? (answered ? null : (kept ?? null));
  const chat = useThread(chatId, reachBack, hidden);
  const engine = useEngine();
  // The first message opens the chat.
  const arrived = useCallback(
    (m: ChatMessage) => {
      chat.add(m);
      setOpened((o) => (o?.agentId === agentId ? o : { agentId, chatId: m.threadId }));
    },
    [chat.add, agentId],
  );
  useEffect(() => {
    if (chatId && agentId) knowAgentChat(chatId, agentId);
  }, [chatId, agentId]);
  // By the agent even once its chat is open, so what it opened with and what comes after wait in one line.
  const { messages, ...sending } = useSending(agentId ? `agent:${agentId}` : null, chatId, chat.messages, arrived);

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
    loading: messages === chat.messages && ((chatId === null && (!ready || kept === undefined)) || (chatId !== null && chat.head === undefined && chat.messages.length === 0)),
    messages,
    ...sending,
    openedAt: chat.openedAt,
    readByAll: chat.readByAll,
    reactions: chat.reactions,
    actions: chat.actions,
    pinned: chat.head?.pinnedMessage ?? null,
    pinnedOlder: chat.pinnedOlder,
    stop: chat.stop,
    loadOlder: chat.loadOlder,
    reach: chat.reach,
    error: chat.error,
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

  const { messages, ...sending } = useSending(chatId ? `thread:${chatId}` : null, chatId, chat.messages, chat.add);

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
    ...sending,
    openedAt: chat.openedAt,
    readByAll: chat.readByAll,
    reactions: chat.reactions,
    actions: chat.actions,
    pinned: chat.head?.pinnedMessage ?? null,
    pinnedOlder: chat.pinnedOlder,
    stop: chat.stop,
    loadOlder: chat.loadOlder,
    reach: chat.reach,
    error: chat.error,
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

  const { messages, ...sending } = useSending(threadId ? `thread:${threadId}` : null, threadId, chat.messages, chat.add);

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
    ...sending,
    openedAt: chat.openedAt,
    readByAll: chat.readByAll,
    reactions: chat.reactions,
    actions: chat.actions,
    pinned: chat.head?.pinnedMessage ?? null,
    pinnedOlder: chat.pinnedOlder,
    stop: chat.stop,
    loadOlder: chat.loadOlder,
    reach: chat.reach,
    error: chat.error,
    expectReply: chat.expectReply,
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
