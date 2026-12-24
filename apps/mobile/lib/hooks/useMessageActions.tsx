import { describeError } from '@ghostaff/shared';
import type { Agent, ChatMessage, Decision, Reaction, ReportReason } from '@ghostaff/shared';
import { isDecisionPart, messageText } from '@ghostaff/shared';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgentPicker, AnswerBar, PinnedBar, ReplyBar } from '@/components/chat/ChatBars';
import { actionsFor, type MenuAction, MessageMenu } from '@/components/chat/MessageMenu';
import { SelectText } from '@/components/chat/SelectText';
import { type Attached, type AttachKind, MAX_FILE_BYTES, pickToAttach, type ReadyFile } from '@/lib/attach';
import { isSending } from '@/lib/chat';
import { answersInChat } from '@/lib/deck';
import { success, tap } from '@/lib/haptics';
import { useEngine } from './useConnections';
import { answerInWords, onInboxChange, openDecisionsOf } from './useDecisions';
import type { RecordedNote } from './useVoiceNote';

/** The camera was refused; the chat's error line offers «Abrir ajustes» beside it (ChatError). */
export const CAMERA_DENIED = 'Ghostaff no tiene permiso para usar la cámara.';
export const ATTACH_FAILED = 'No se ha podido adjuntar. Prueba otra vez.';

// What you do with the messages of a chat, as in WhatsApp (docs/plans/ongoing/
// chat-like-whatsapp.md, phase 2), for General and every chat with an agent:
// hold one for its menu (reactions, reply, copy, forward to an agent, pin,
// edit, delete, select its text, report an agent's to Ghostaff), swipe it to reply (the keyboard opens to write
// it), tap a quote to go to it, tap its bubble twice for 👍 (as in Telegram).
// One hook, so both screens behave the same.

/** What two quick taps on a bubble react with. */
export const DOUBLE_TAP_REACTION = '👍';

/** What the database takes in the words of an answer (answer_decision). */
const MAX_ANSWER = 2000;

interface Actions {
  edit: (messageId: string, body: string) => Promise<void>;
  remove: (messageId: string) => Promise<void>;
  react: (messageId: string, emoji: string | null, me: string) => Promise<void>;
  pin: (messageId: string | null) => Promise<void>;
  forward: (messageId: string, agentId: string) => Promise<string>;
  report: (messageId: string, why: ReportReason) => Promise<void>;
}

const NO_REACTIONS: Reaction[] = [];
const sameReactions = (a: Reaction[], b: Reaction[]) => a.length === b.length && a.every((r, i) => r.userId === b[i]!.userId && r.emoji === b[i]!.emoji);

export function useMessageActions(opts: {
  messages: ChatMessage[];
  reactions: Reaction[];
  actions: Actions;
  me?: string;
  /** The person may write here (talk). */
  canWrite: boolean;
  pinned: string | null;
  /** The agents the person may talk to: where a message can be forwarded. */
  agents: Agent[];
  send: (body: string, quoted?: string | null) => Promise<void>;
  sendVoice?: (note: RecordedNote, tagged: string[], quoted?: string | null) => Promise<void>;
  /** Turns a spoken answer to a decision into words, which the person sees before sending them. */
  dictate?: (orgId: string, note: RecordedNote) => Promise<string>;
  /** Sends photos or documents (phase 3), the words and the quote with the first; without it there is no clip. */
  sendFiles?: (files: ReadyFile[], caption: string, quoted?: string | null) => Promise<void>;
  /** Which chat this is, where one screen can turn into another's: what was picked for one never goes to the other. */
  chat?: string | null;
  /** The pinned message when it isn't among `messages`, being older than the ones loaded. */
  pinnedOlder?: ChatMessage | null;
  /** Goes to a message, loading the chat back to it if need be (useGoToMessage). The same function on every render, or the messages draw again. */
  jumpTo: (messageId: string) => void;
  onError: (e: string) => void;
}) {
  const { messages, reactions, actions, me, canWrite, pinned, agents, jumpTo, onError } = opts;
  const engine = useEngine();
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [replyTo, setReplyToState] = useState<ChatMessage | null>(null);
  // Each reply started counts, so replying to the same message again puts the cursor back in the box.
  const [replies, setReplies] = useState(0);
  // The decision the box answers (decision-in-chat.md, decision 4): replying to a message whose one open decision
  // can be answered here, or «Responder con mis palabras» on a card. Words sent then are its answer, not a message.
  const [answering, setAnswering] = useState<Decision | null>(null);
  const [dictated, setDictated] = useState<{ key: string; text: string } | null>(null);
  // Which decision a reply just started answers, still being read: what is sent meanwhile waits for it. Left null
  // by a read that failed, so the next send reads again.
  const looking = useRef<{ ids: string[]; found: Promise<Decision | null> | null } | null>(null);
  // Counts what the box is for: words still being transcribed when it changes belong to none of what comes after.
  const aim = useRef(0);
  const lookUp = useCallback((of: { ids: string[]; found: Promise<Decision | null> | null }) => {
    of.found ??= openDecisionsOf(of.ids).then(
      (open) => {
        const one = open.length === 1 && answersInChat(open[0]!) ? open[0]! : null;
        if (looking.current === of) setAnswering(one);
        return one;
      },
      (e: unknown) => {
        of.found = null;
        throw e;
      },
    );
    return of.found;
  }, []);
  const setReplyTo = useCallback((m: ChatMessage | null) => {
    setReplyToState(m);
    setAnswering(null);
    setDictated(null);
    looking.current = null;
    aim.current++;
    if (!m) return;
    setReplies((n) => n + 1);
    const ids = m.parts.filter(isDecisionPart).map((p) => p.decisionId);
    if (!ids.length) return;
    looking.current = { ids, found: null };
    // Said when the words are sent, which wait on it.
    lookUp(looking.current).catch(() => {});
  }, [lookUp]);
  /** The decision the box answers now, once known. */
  const answered = async () => answering ?? (looking.current ? await lookUp(looking.current) : null);
  // Answered meanwhile with its card's buttons, the box is for messages again.
  const answeringId = answering?.id;
  useEffect(() => {
    if (!answeringId) return;
    return onInboxChange(() => {
      const at = aim.current;
      openDecisionsOf([answeringId]).then(
        (open) => {
          if (open.length || at !== aim.current) return;
          looking.current = null;
          aim.current++;
          setAnswering(null);
        },
        () => {}, // Not known: sending says it, if it was answered.
      );
    });
  }, [answeringId]);
  const answerDecisionInWords = useCallback(
    (d: Decision) => {
      setReplyTo(null);
      setEditing(null);
      setAnswering(d);
      setReplies((n) => n + 1);
    },
    [setReplyTo],
  );
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [selecting, setSelecting] = useState<ChatMessage | null>(null);

  // A message whose reactions didn't change keeps its list, so it isn't drawn again for someone else's.
  const byMessageNow = useRef(new Map<string, Reaction[]>());
  const byMessage = useMemo(() => {
    const map = new Map<string, Reaction[]>();
    for (const r of reactions) map.set(r.messageId, [...(map.get(r.messageId) ?? []), r]);
    for (const [id, list] of map) {
      const before = byMessageNow.current.get(id);
      if (before && sameReactions(before, list)) map.set(id, before);
    }
    return map;
  }, [reactions]);
  byMessageNow.current = byMessage;

  const fail = useCallback((e: unknown) => onError(describeError(e).text), [onError]);

  const react = useCallback(
    (m: ChatMessage, emoji: string | null) => {
      if (!me) return;
      void actions.react(m.id, emoji, me).catch(fail);
    },
    [actions, me, fail],
  );

  const myReactionTo = useCallback((m: ChatMessage) => (me ? (byMessageNow.current.get(m.id) ?? []).find((r) => r.userId === me)?.emoji ?? null : null), [me]);

  // Each message's handlers, made once while they do the same: new ones would draw every message again (MessageView).
  const handlersOf = useMemo(() => {
    const make = (m: ChatMessage) => ({
      onReact: canWrite && !isSending(m) ? (emoji: string | null) => react(m, emoji) : undefined,
      onMenu: m.deletedAt || isSending(m)
        ? undefined
        : () => {
            tap();
            setMenuFor(m);
          },
      onReply: canWrite && !m.deletedAt && !isSending(m) && m.state !== 'working' ? () => { setEditing(null); setReplyTo(m); } : undefined,
      onAnswerInWords: canWrite ? answerDecisionInWords : undefined,
      // The same toggle as picking 👍 in the menu: yours goes if it was 👍, else 👍 becomes yours.
      onDoubleTap: canWrite && !m.deletedAt && !isSending(m) && m.state !== 'working' ? () => react(m, myReactionTo(m) === DOUBLE_TAP_REACTION ? null : DOUBLE_TAP_REACTION) : undefined,
      onQuotePress: jumpTo,
    });
    const made = new WeakMap<ChatMessage, ReturnType<typeof make>>();
    return (m: ChatMessage) => {
      const handlers = made.get(m) ?? make(m);
      made.set(m, handlers);
      return handlers;
    };
  }, [canWrite, react, jumpTo, setReplyTo, myReactionTo, answerDecisionInWords]);
  const itemProps = useCallback((m: ChatMessage) => ({ ...handlersOf(m), reactions: byMessage.get(m.id) ?? NO_REACTIONS }), [handlersOf, byMessage]);

  const onAction = (a: MenuAction) => {
    const m = menuFor;
    if (!m) return;
    if (a === 'reply') {
      setEditing(null);
      setReplyTo(m);
    } else if (a === 'copy') void Clipboard.setStringAsync(messageText(m.parts));
    else if (a === 'select') setSelecting(m);
    else if (a === 'forward') setForwarding(m);
    else if (a === 'pin') void actions.pin(m.id).catch(fail);
    else if (a === 'unpin') void actions.pin(null).catch(fail);
    else if (a === 'edit') {
      setReplyTo(null);
      setEditing(m);
    } else if (a === 'delete') void actions.remove(m.id).catch(fail);
  };

  const menuNow = useRef(menuFor);
  menuNow.current = menuFor;
  /** Its menu says when it didn't go; closed by then, the chat's error line does. */
  const report = async (messageId: string, why: ReportReason) => {
    try {
      await actions.report(messageId, why);
    } catch (e) {
      if (menuNow.current?.id !== messageId) fail(e);
      throw e;
    }
  };

  const replyNow = useRef(replyTo);
  replyNow.current = replyTo;
  /**
   * Sends something new, replying to the message quoted: the quote leaves the box at once with it (the chat shows it
   * on its way, sendQueue.ts), and comes back if nothing was sent and nothing else is quoted by then.
   */
  const withQuote = async (go: (quoted: string | null) => Promise<void>) => {
    const quoted = replyTo;
    if (quoted) setReplyTo(null);
    try {
      await go(quoted?.id ?? null);
    } catch (e) {
      if (quoted && !replyNow.current) setReplyTo(quoted);
      throw e;
    }
  };
  const sendReplying = (body: string) => withQuote((quoted) => opts.send(body, quoted));

  /** The box's send: the edit of the message being edited, or a message replying to the one quoted. */
  const send = useCallback(
    async (body: string) => {
      if (editing) {
        await actions.edit(editing.id, body);
        setEditing(null);
        return;
      }
      const decision = await answered();
      if (decision) {
        await answerInWords(engine, decision.id, body);
        success();
        setReplyTo(null);
        return;
      }
      await sendReplying(body);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editing, replyTo, answering, actions, opts.send, engine],
  );

  /** A new message, never the edit of the one being edited: an answer tapped under a question (useQuickPicks). */
  const answer = useCallback(
    (body: string) => sendReplying(body),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [replyTo, opts.send],
  );

  const sendVoice = useMemo(
    () =>
      opts.sendVoice
        ? async (note: RecordedNote, tagged: string[]) => {
            const decision = await answered();
            if (decision) {
              const at = aim.current;
              const said = opts.dictate ? await opts.dictate(decision.orgId, note) : '';
              if (at !== aim.current) return;
              if (!said) throw new Error('No se ha oído nada. Prueba otra vez.');
              setDictated({ key: `dictated-${Date.now()}`, text: said });
              return;
            }
            await opts.sendVoice!(note, tagged, replyTo?.id ?? null);
            setReplyTo(null);
          }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.sendVoice, opts.dictate, replyTo, answering],
  );

  /**
   * The clip and the camera: what is picked waits inside the box, above the words (AttachedFiles); picking again
   * adds to it. «Enviar» sends each file, the first with the words and replying to what is quoted.
   */
  const chat = opts.chat ?? null;
  const [waiting, setWaiting] = useState<{ chat: string | null; files: ReadyFile[] }>({ chat, files: [] });
  const picked = waiting.chat === chat ? waiting.files : [];
  const show = (files: ReadyFile[]) => {
    const big = files.find((f) => f.data.size > MAX_FILE_BYTES);
    if (big) {
      onError(`«${big.name}» pasa de 25 MB.`);
      return;
    }
    // The box is for these now: not for an edit, nor for a decision's answer, which takes no files.
    setEditing(null);
    setAnswering(null);
    looking.current = null;
    setWaiting((w) => ({ chat, files: w.chat === chat ? [...w.files, ...files] : files }));
  };
  const attach = useMemo(
    () =>
      opts.sendFiles
        ? async (kind: AttachKind) => {
            let got: Attached;
            try {
              got = await pickToAttach(kind);
            } catch {
              onError(ATTACH_FAILED);
              return;
            }
            if (!got) return;
            if ('denied' in got) {
              onError(CAMERA_DENIED);
              return;
            }
            show(got.files);
          }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.sendFiles, onError, chat],
  );
  const sendPicked = async (caption: string) => {
    const files = picked;
    if (!files.length || !opts.sendFiles) return;
    // They leave the box at once and wait in the chat; back in it only if they couldn't be sent at all.
    setWaiting({ chat, files: [] });
    try {
      await withQuote((quoted) => opts.sendFiles!(files, caption, quoted));
    } catch (e) {
      setWaiting((w) => (w.chat === chat ? { chat, files: [...files, ...w.files] } : w));
      throw e;
    }
  };

  const pinnedNow = pinned ? (messages.find((m) => m.id === pinned) ?? (opts.pinnedOlder?.id === pinned ? opts.pinnedOlder : null)) : null;
  const pinnedMessage = pinnedNow && !pinnedNow.deletedAt ? pinnedNow : null;
  const pinnedBar: ReactNode = pinnedMessage ? (
    <PinnedBar message={pinnedMessage} onPress={() => jumpTo(pinnedMessage.id)} onUnpin={canWrite ? () => void actions.pin(null).catch(fail) : undefined} />
  ) : null;

  const above: ReactNode = editing ? (
    <ReplyBar message={editing} editing onClose={() => setEditing(null)} />
  ) : answering ? (
    <AnswerBar question={answering.question} onClose={() => setReplyTo(null)} />
  ) : replyTo ? (
    <ReplyBar message={replyTo} onClose={() => setReplyTo(null)} />
  ) : null;

  const overlays: ReactNode = (
    <>
      <MessageMenu
        message={menuFor}
        actions={menuFor ? actionsFor(menuFor, { me, canWrite, pinned: pinned === menuFor.id, canForward: agents.length > 0 }) : []}
        myReaction={menuFor ? myReactionTo(menuFor) : null}
        canReact={canWrite}
        onReact={(e) => menuFor && react(menuFor, e)}
        onAction={onAction}
        onReport={report}
        onClose={() => setMenuFor(null)}
      />
      <SelectText text={selecting ? messageText(selecting.parts) : null} onClose={() => setSelecting(null)} />
      <AgentPicker
        visible={forwarding !== null}
        agents={agents}
        onClose={() => setForwarding(null)}
        onPick={(a) => {
          const m = forwarding;
          setForwarding(null);
          if (!m) return;
          void actions
            .forward(m.id, a.id)
            .then(() => router.push(`/chat/${a.id}`))
            .catch(fail);
        }}
      />
    </>
  );

  return {
    itemProps,
    overlays,
    above,
    pinnedBar,
    send,
    answer,
    sendVoice,
    prefill: editing ? { key: editing.id, text: messageText(editing.parts) } : dictated,
    /** The box holds the answer to a decision, not a message. */
    answering: !!answering,
    /** For the Composer: a new value each time a reply starts (a swipe, or «Responder»), so the keyboard opens to write it. */
    focusKey: replyTo || answering ? `${replyTo?.id ?? answering!.id}:${replies}` : null,
    /** For the Composer: an answer takes fewer characters than a message. */
    maxLength: answering ? MAX_ANSWER : undefined,
    // A file answers nothing.
    attach: answering ? undefined : attach,
    /** For the Composer: what was picked, waiting in the box; out of it while it edits a message or answers a decision. */
    attached:
      picked.length && !editing && !answering
        ? { files: picked, onRemove: (f: ReadyFile) => setWaiting((w) => ({ ...w, files: w.files.filter((x) => x !== f) })), onSend: sendPicked }
        : null,
    /**
     * What another app shared, ready to go as if picked here (share-sheet.md, Android): the files and the words in
     * the box. False when this chat can't take files (the words still go in the box).
     */
    offer: (files: ReadyFile[], text: string): boolean => {
      const takes = files.length > 0 && !!opts.sendFiles;
      if (takes) show(files);
      if (text) setDictated({ key: `shared-${Date.now()}`, text });
      return takes || !files.length;
    },
  };
}
