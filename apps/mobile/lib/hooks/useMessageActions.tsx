import { describeError } from '@ghostaff/shared';
import type { Agent, ChatMessage, Reaction } from '@ghostaff/shared';
import { messageText } from '@ghostaff/shared';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { AgentPicker, PinnedBar, ReplyBar } from '@/components/chat/ChatBars';
import { actionsFor, type MenuAction, MessageMenu } from '@/components/chat/MessageMenu';
import { SelectText } from '@/components/chat/SelectText';
import type { OutgoingFile } from '@ghostaff/shared/services';
import { type AttachKind, MAX_FILE_BYTES, pickToAttach } from '@/lib/attach';
import { tap } from '@/lib/haptics';
import type { RecordedNote } from './useVoiceNote';

/** The camera was refused; the chat's error line offers «Abrir ajustes» beside it (ChatError). */
export const CAMERA_DENIED = 'Ghostaff no tiene permiso para usar la cámara.';

// What you do with the messages of a chat, as in WhatsApp (docs/plans/ongoing/
// chat-like-whatsapp.md, phase 2), for General and every chat with an agent:
// hold one for its menu (reactions, reply, copy, forward to an agent, pin,
// edit, delete, select its text), swipe it to reply (the keyboard opens to write
// it), tap a quote to go to it, tap its bubble twice for 👍 (as in Telegram).
// One hook, so both screens behave the same.

/** What two quick taps on a bubble react with. */
export const DOUBLE_TAP_REACTION = '👍';

interface Actions {
  edit: (messageId: string, body: string) => Promise<void>;
  remove: (messageId: string) => Promise<void>;
  react: (messageId: string, emoji: string | null, me: string) => Promise<void>;
  pin: (messageId: string | null) => Promise<void>;
  forward: (messageId: string, agentId: string) => Promise<string>;
}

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
  /** Sends a photo or a document (phase 3); without it there is no clip. */
  sendFile?: (file: OutgoingFile) => Promise<void>;
  /** Scrolls the list to a message (ChatList's jumpTo). */
  jumpTo: (messageId: string) => void;
  onError: (e: string) => void;
}) {
  const { messages, reactions, actions, me, canWrite, pinned, agents, jumpTo, onError } = opts;
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [replyTo, setReplyToState] = useState<ChatMessage | null>(null);
  // Each reply started counts, so replying to the same message again puts the cursor back in the box.
  const [replies, setReplies] = useState(0);
  const setReplyTo = useCallback((m: ChatMessage | null) => {
    setReplyToState(m);
    if (m) setReplies((n) => n + 1);
  }, []);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [selecting, setSelecting] = useState<ChatMessage | null>(null);

  const byMessage = useMemo(() => {
    const map = new Map<string, Reaction[]>();
    for (const r of reactions) map.set(r.messageId, [...(map.get(r.messageId) ?? []), r]);
    return map;
  }, [reactions]);

  const fail = useCallback((e: unknown) => onError(describeError(e).text), [onError]);

  const react = useCallback(
    (m: ChatMessage, emoji: string | null) => {
      if (!me) return;
      void actions.react(m.id, emoji, me).catch(fail);
    },
    [actions, me, fail],
  );

  const myReactionTo = useCallback((m: ChatMessage) => (me ? (byMessage.get(m.id) ?? []).find((r) => r.userId === me)?.emoji ?? null : null), [byMessage, me]);

  const itemProps = useCallback(
    (m: ChatMessage) => ({
      reactions: byMessage.get(m.id) ?? [],
      onReact: canWrite ? (emoji: string | null) => react(m, emoji) : undefined,
      onMenu: m.deletedAt
        ? undefined
        : () => {
            tap();
            setMenuFor(m);
          },
      onReply: canWrite && !m.deletedAt && m.state !== 'working' ? () => { setEditing(null); setReplyTo(m); } : undefined,
      // The same toggle as picking 👍 in the menu: yours goes if it was 👍, else 👍 becomes yours.
      onDoubleTap: canWrite && !m.deletedAt && m.state !== 'working' ? () => react(m, myReactionTo(m) === DOUBLE_TAP_REACTION ? null : DOUBLE_TAP_REACTION) : undefined,
      onQuotePress: jumpTo,
    }),
    [byMessage, canWrite, react, jumpTo, setReplyTo, myReactionTo],
  );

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

  /** The box's send: the edit of the message being edited, or a message replying to the one quoted. */
  const send = useCallback(
    async (body: string) => {
      if (editing) {
        await actions.edit(editing.id, body);
        setEditing(null);
        return;
      }
      await opts.send(body, replyTo?.id ?? null);
      setReplyTo(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editing, replyTo, actions, opts.send],
  );

  /** A new message, never the edit of the one being edited: an answer tapped under a question (useQuickPicks). */
  const answer = useCallback(
    async (body: string) => {
      await opts.send(body, replyTo?.id ?? null);
      setReplyTo(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [replyTo, opts.send],
  );

  const sendVoice = useMemo(
    () =>
      opts.sendVoice
        ? async (note: RecordedNote, tagged: string[]) => {
            await opts.sendVoice!(note, tagged, replyTo?.id ?? null);
            setReplyTo(null);
          }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.sendVoice, replyTo],
  );

  /** The clip and the camera: picks, then sends each file, the first replying to what is quoted. */
  const [sending, setSending] = useState(false);
  const attach = useMemo(
    () =>
      opts.sendFile
        ? async (kind: AttachKind) => {
            const picked = await pickToAttach(kind).catch(() => null);
            if (!picked) return;
            if ('denied' in picked) {
              onError(CAMERA_DENIED);
              return;
            }
            const big = picked.files.find((f) => f.data.size > MAX_FILE_BYTES);
            if (big) {
              onError(`«${big.name}» pasa de 25 MB.`);
              return;
            }
            setSending(true);
            try {
              for (const [i, f] of picked.files.entries()) await opts.sendFile!({ ...f, quote: i === 0 ? replyTo?.id ?? null : null });
              setReplyTo(null);
            } catch (e) {
              fail(e);
            } finally {
              setSending(false);
            }
          }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.sendFile, replyTo, fail, onError],
  );

  const pinnedMessage = pinned ? messages.find((m) => m.id === pinned && !m.deletedAt) ?? null : null;
  const pinnedBar: ReactNode = pinnedMessage ? (
    <PinnedBar message={pinnedMessage} onPress={() => jumpTo(pinnedMessage.id)} onUnpin={canWrite ? () => void actions.pin(null).catch(fail) : undefined} />
  ) : null;

  const above: ReactNode = editing ? (
    <ReplyBar message={editing} editing onClose={() => setEditing(null)} />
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
    prefill: editing ? { key: editing.id, text: messageText(editing.parts) } : null,
    /** For the Composer: a new value each time a reply starts (a swipe, or «Responder»), so the keyboard opens to write it. */
    focusKey: replyTo ? `${replyTo.id}:${replies}` : null,
    attach,
    sendingFiles: sending,
  };
}
