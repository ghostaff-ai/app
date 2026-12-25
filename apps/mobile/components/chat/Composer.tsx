import { describeError } from '@ghostaff/shared';
import { completeMention, mentionQuery, mentionSuggestions, onlyMentions, withoutAppPasswords } from '@ghostaff/shared';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Linking, Modal, PanResponder, Platform, Pressable, Text, TextInput, type TextInputInstance, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ModalTouch } from '@/components/ModalTouch';
import { AttachedFiles } from '@/components/chat/AttachedFiles';
import { EmojiPicker } from '@/components/chat/EmojiPicker';
import { clock, LiveWave } from '@/components/chat/RecordingBar';
import { UnsentNotePlayer } from '@/components/chat/UnsentNotePlayer';
import { ArrowUp, Camera, CaretLeft, CaretUp, Eye, FileText, Icon, ImageSquare, LockSimple, Microphone, Paperclip, Pause, PaperPlaneRight, Smiley, Trash } from '@/components/icons';
import { Announced, Button } from '@/components/ui';
import type { AttachKind, ReadyFile } from '@/lib/attach';
import { tap } from '@/lib/haptics';
import { holdMove, holdRelease } from '@/lib/hold';
import { useGrowingTextarea } from '@/lib/hooks/useGrowingTextarea';
import { DENIED, type RecordedNote, useVoiceNote } from '@/lib/hooks/useVoiceNote';
import { loadDraft, peekDraft, saveDraft } from '@/lib/drafts';
import { useColorVars, usePalette } from '@/lib/theme';

// Where a person writes in a chat, as in WhatsApp (docs/plans/ready/
// chat-like-whatsapp.md): a growing text box and one round button, the mic
// while the box is empty and send once there is text. Hold the mic to record
// and let go to send; slide left to cancel; slide up to lock, and the note
// goes on hands-free with pause, bin and send (decision 4). A short tap says
// how. With only @mentions in the box, the note goes tagged to them (general-
// chat.md, decision 6). A screen reader's «activate» starts a locked note.
// Typing @ offers the agents and people that can be mentioned. With «Ver», or
// in a conversation its opener keeps to reading, it turns into a quiet line.
// What is typed and not sent stays as the chat's draft (drafts.ts): leave and
// come back, even after closing the app, and it is still in the box.
// An app password pasted in the box is never sent (mail-from-direccion.md): it
// leaves the box and goes to the chat's mail card, if there is one to fill.
// Its row is 52 points tall, its icons 26, as big as WhatsApp's under a thumb
// (Álvaro, 2026-12-12: «los botones de abajo son muy pequeños»).
// Held, the mic grows by a scale, which takes no room, so the chat above stays
// exactly where it is; slid up to lock, it stays under the finger until it
// lets go, and only then the locked panel takes its place (Álvaro, 2026-12-13).
// The box stays still while an agent writes: stopping a reply is on the reply,
// beside the agent (Message.tsx), not here (Álvaro, 2026-12-13). The camera is
// in the clip's sheet, not a button of its own. What the clip picks waits inside
// the box, above the words, and goes with them (AttachedFiles).

/** How much the mic grows while held: 52 points to about 64, drawn bigger without taking more room. */
const HELD_SCALE = 64 / 52;

/** What the database takes in one message (post_message). */
const MAX_LENGTH = 8000;

type Mode = 'idle' | 'holding' | 'locked';

export function Composer({
  placeholder,
  names,
  onSend,
  autoFocus,
  onVoiceNote,
  above,
  prefill,
  onAttach,
  attached,
  onTyping,
  draftKey,
  onPassword,
  focusKey,
  maxLength = MAX_LENGTH,
  holdsUntilSent = false,
}: {
  placeholder: string;
  /** What @ can complete to. */
  names: string[];
  /** A new message leaves the box at once and waits in the chat until it goes (sendQueue.ts). A rejection means it wasn't sent, and gives its words back. */
  onSend: (text: string) => Promise<void>;
  autoFocus?: boolean;
  /**
   * Sends a recorded voice note, with the names the box tagged when it was
   * started; without it there is no mic. A rejection keeps the note to send again.
   */
  onVoiceNote?: (note: RecordedNote, tagged: string[]) => Promise<void>;
  /** A bar above the box: the message being replied to, or the one being edited (chat-like-whatsapp.md, phase 2). */
  above?: ReactNode;
  /** Words to put in the box (editing a message); a new `key` puts them again. */
  prefill?: { key: string; text: string } | null;
  /** The clip, whose sheet has the camera too (chat-like-whatsapp.md, phase 3); without it there is none. */
  onAttach?: (kind: AttachKind) => void;
  /**
   * What was picked and waits in the box: «Enviar» sends it, with the words if there are any, instead of `onSend`.
   * A rejection means nothing went, and gives the words back.
   */
  attached?: { files: ReadyFile[]; onRemove: (file: ReadyFile) => void; onSend: (caption: string) => Promise<void> } | null;
  /** Tells the others you are typing or recording (phase 4). */
  onTyping?: (kind: 'typing' | 'recording') => void;
  /** Where what is typed and not sent is kept (drafts.ts); without it, nothing is. */
  draftKey?: string | null;
  /** Hands an app password taken out of the box to the chat's mail card; false when there is none to take it. */
  onPassword?: (password: string) => Promise<boolean>;
  /** Each new value puts the cursor in the box, keyboard up: a reply was just started, to be written there (as in WhatsApp). */
  focusKey?: string | null;
  /** Fewer characters than a message takes: a decision's answer. */
  maxLength?: number;
  /** The words stay in the box, its button busy, until sent: where nothing else would show them meanwhile. */
  holdsUntilSent?: boolean;
}) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(() => (draftKey ? (peekDraft(draftKey) ?? '') : ''));
  const textNow = useRef(text);
  textNow.current = text;
  const draftKeyNow = useRef(draftKey);
  draftKeyNow.current = draftKey;
  /** Editing a message: its words are in the box, and they aren't the draft. */
  const editing = useRef(false);
  const draftNow = () => (draftKey ? (peekDraft(draftKey) ?? '') : '');
  /** What the person puts in the box, kept as the draft unless it is an edit. */
  const change = (t: string) => {
    textNow.current = t;
    setText(t);
    if (draftKey && !editing.current) saveDraft(draftKey, t);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordNote, setPasswordNote] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [mode, setMode] = useState<Mode>('idle');
  // The finger is still on the mic. Locked by sliding up, the mic stays where it is until it lets go: taken away
  // under the finger, it left the touch system holding a view that was gone, and the first tap on «Enviar» was lost.
  const [fingerDown, setFingerDown] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const [sheet, setSheet] = useState(false);
  // What the clip's sheet was closed to pick. On iOS a picker is presented over the topmost
  // screen, and while the sheet is still closing that is the sheet, which takes the picker
  // away with it: nothing opens. So there it opens from onDismiss, once the sheet is gone;
  // Android and the web have no onDismiss and nothing in the way, so it opens at once.
  const chosen = useRef<AttachKind | null>(null);
  const openChosen = () => {
    const kind = chosen.current;
    chosen.current = null;
    if (kind) onAttach?.(kind);
  };
  const themed = useColorVars();
  useEffect(() => {
    if (prefill) {
      editing.current = true;
      setText(prefill.text);
      input.current?.focus();
    } else if (editing.current) {
      // The edit is over (sent or put away): the draft comes back.
      editing.current = false;
      setText(draftNow());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.key]);
  // Another chat, or this one opened again: its draft, read from the phone the first time.
  const typed = useRef(false);
  useEffect(() => {
    if (!draftKey) return;
    typed.current = false;
    const known = peekDraft(draftKey);
    if (known !== undefined) {
      if (!editing.current) setText(known);
      return;
    }
    let alive = true;
    void loadDraft(draftKey).then((t) => {
      if (alive && t && !typed.current && !editing.current) setText(t);
    });
    return () => {
      alive = false;
    };
  }, [draftKey]);
  useEffect(() => {
    if (!focusKey) return;
    // After the frame: «Responder» comes from the message menu, and iOS ignores a focus
    // asked for while that menu is still closing.
    const t = setTimeout(() => input.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [focusKey]);
  const modeRef = useRef<Mode>('idle');
  const slide = useRef(new Animated.Value(0)).current;
  const input = useRef<TextInputInstance>(null);
  useGrowingTextarea(input, text);

  // The names the box tags while it holds nothing else: they go with the note, and leave the box once it is sent.
  const tags = onlyMentions(text, names);
  const tagged = useRef<string[]>([]);
  const voice = useVoiceNote({
    send: async (note) => {
      if (!onVoiceNote) throw new Error('voice notes are off');
      await onVoiceNote(note, tagged.current);
      if (tagged.current.length > 0) change('');
      tagged.current = [];
    },
    // A note that didn't go is kept with the chat's draft, and survives the same things.
    keepKey: draftKey,
  });

  const setModeBoth = (m: Mode) => {
    modeRef.current = m;
    setMode(m);
  };

  const query = mentionQuery(text);
  const suggestions = query === null ? [] : mentionSuggestions(query, names);
  const hasText = text.trim().length > 0 && tags === null;
  const ready = !busy && (!!attached || hasText);
  const micMode = onVoiceNote !== undefined && !hasText && !attached;

  const send = async () => {
    if (!ready) return;
    setError(null);
    const { text: rest, found } = withoutAppPasswords(text);
    if (found.length) {
      change(rest.replace(/[ \t]{2,}/g, ' ').trim());
      const chat = draftKey;
      const taken = await onPassword?.(found[0]!);
      // Another chat's box by now: the note isn't about it.
      if (draftKeyNow.current !== chat) return;
      setPasswordNote(
        taken
          ? 'Eso es una contraseña: no la he enviado. Está en la tarjeta del correo, en su campo seguro.'
          : 'Eso parece una contraseña: no la he enviado. Para conectar tu correo, pídeselo a Dirección: te abre una tarjeta segura.',
      );
      return;
    }
    setPasswordNote(null);
    const body = text.trim();
    if (!attached && (editing.current || holdsUntilSent)) {
      const wasEditing = editing.current;
      setBusy(true);
      try {
        await onSend(body);
        // After an edit the draft comes back; a message sent was the draft.
        if (wasEditing) setText(draftNow());
        else change('');
        voice.clearError();
        tap();
      } catch (e) {
        setError(describeError(e).text);
      } finally {
        setBusy(false);
      }
      return;
    }
    // A message leaves the box at once, as in WhatsApp: the chat shows it on its way. If it couldn't even be put
    // there, its words come back, unless something new is being written by then.
    const from = draftKey;
    change('');
    voice.clearError();
    tap();
    try {
      await (attached ? attached.onSend(body) : onSend(body));
    } catch (e) {
      setError(describeError(e).text);
      if (draftKeyNow.current === from && !textNow.current.trim()) change(body);
    }
  };

  const begin = (locked: boolean) => {
    setHint(false);
    tagged.current = tags ?? [];
    setModeBoth(locked ? 'locked' : 'holding');
    tap();
    void voice.start();
  };
  const end = () => {
    slide.setValue(0);
    setModeBoth('idle');
  };

  // Hold, slide and let go: React Native's own responder, so it ships over the air.
  const pressedAt = useRef(0);
  const hold = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          pressedAt.current = Date.now();
          setFingerDown(true);
          begin(false);
        },
        onPanResponderMove: (_, g) => {
          if (modeRef.current !== 'holding') return;
          slide.setValue(Math.min(0, g.dx));
          const move = holdMove(g.dx, g.dy);
          if (move === 'cancel') {
            void voice.cancel();
            end();
          } else if (move === 'lock') {
            slide.setValue(0);
            setModeBoth('locked');
            tap();
          }
        },
        onPanResponderRelease: () => {
          setFingerDown(false);
          if (modeRef.current !== 'holding') return;
          if (holdRelease(Date.now() - pressedAt.current) === 'tap') {
            void voice.cancel();
            setHint(true);
          } else {
            void voice.finish();
          }
          end();
        },
        onPanResponderTerminate: () => {
          setFingerDown(false);
          if (modeRef.current !== 'holding') return;
          void voice.finish();
          end();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [voice.start, voice.finish, voice.cancel, tags?.join('|')],
  );

  const recording = voice.state === 'recording' || voice.state === 'paused';
  const sending = voice.state === 'sending';
  // Once a note is over (sent, cancelled, stopped by a call) or never began
  // (no microphone), the box comes back.
  const active = useRef(false);
  useEffect(() => {
    if (voice.state !== 'idle') active.current = true;
    else if (active.current || voice.error) {
      active.current = false;
      if (modeRef.current !== 'idle') end();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.state, voice.error]);
  // While recording, the others read «está grabando un audio…».
  useEffect(() => {
    if (voice.state === 'recording') onTyping?.('recording');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.state, voice.seconds]);
  const showLocked = mode === 'locked' && !fingerDown && (recording || voice.state === 'idle');
  const lockedUnderFinger = mode === 'locked' && fingerDown;
  const showHolding = mode === 'holding' || lockedUnderFinger;
  return (
    <View testID="composer" className="px-2 pt-2" style={{ paddingBottom: Math.max(12, insets.bottom + 8) }}>
      {suggestions.length > 0 ? (
        <View className="mb-2 flex-row flex-wrap gap-2 px-1" accessibilityLabel="Mencionar a">
          {suggestions.map((n) => (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityLabel={`Mencionar a ${n}`}
              onPress={() => {
                change(completeMention(text, n));
                input.current?.focus();
              }}
              className="rounded-full bg-theirs px-3 py-1.5 active:opacity-70"
            >
              <Text className="text-footnote text-ink">@{n}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {above}
      {error ? <Announced className="mb-1 ml-3 text-footnote text-no">No se ha enviado. {error}</Announced> : null}
      {passwordNote ? (
        <Text testID="password-note" accessibilityLiveRegion="polite" className="mb-1 ml-3 text-footnote text-muted">
          {passwordNote}
        </Text>
      ) : null}
      {hint ? (
        <Text testID="hold-hint" className="mb-1 ml-3 text-footnote text-muted">
          Mantén pulsado para grabar, suelta para enviar
        </Text>
      ) : null}
      {voice.error ? (
        <View className="mb-1 ml-3 flex-row flex-wrap items-center gap-x-3">
          <Announced className="text-footnote text-no">{voice.error}</Announced>
          {voice.error === DENIED && Platform.OS !== 'web' ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Abrir ajustes" onPress={() => void Linking.openSettings()} hitSlop={8} className="active:opacity-70">
              <Text className="text-footnote text-ink underline">Abrir ajustes</Text>
            </Pressable>
          ) : null}
          {voice.held && !recording ? (
            <>
              {voice.heldUri ? <UnsentNotePlayer uri={voice.heldUri} /> : null}
              <Pressable accessibilityRole="button" accessibilityLabel="Enviar la nota" onPress={() => void voice.resend()} hitSlop={8} className="active:opacity-70">
                <Text className="text-footnote text-ink underline">Enviar</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Descartar la nota" onPress={voice.discard} hitSlop={8} className="active:opacity-70">
                <Text className="text-footnote text-muted underline">Descartar</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      ) : null}

      {showLocked ? (
        <View testID="recording-locked" className="rounded-3xl bg-theirs px-3 py-2">
          <View className="flex-row items-center gap-2" accessibilityLabel={`${voice.state === 'paused' ? 'En pausa' : 'Grabando'}, ${clock(voice.seconds)}`}>
            <View className={`h-2.5 w-2.5 rounded-full ${voice.state === 'paused' ? 'bg-muted' : 'bg-no'}`} />
            <Text className="text-base text-ink" style={{ fontVariant: ['tabular-nums'] }}>
              {clock(voice.seconds)}
            </Text>
            <LiveWave levels={voice.live} colour={c.muted} />
          </View>
          <View className="mt-2 flex-row items-center justify-between">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Descartar la grabación"
              onPress={() => {
                void voice.cancel();
                end();
              }}
              hitSlop={8}
              className="h-12 w-12 items-center justify-center active:opacity-60"
            >
              <Icon icon={Trash} size={26} color={c.muted} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={voice.state === 'paused' ? 'Seguir grabando' : 'Pausar la grabación'}
              onPress={() => (voice.state === 'paused' ? voice.resume() : voice.pause())}
              hitSlop={8}
              className="h-12 w-12 items-center justify-center active:opacity-60"
            >
              <Icon icon={voice.state === 'paused' ? Microphone : Pause} size={28} color={c.no} weight="fill" />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Enviar nota de voz"
              onPress={() => {
                void voice.finish();
                end();
              }}
              className="h-12 w-12 items-center justify-center rounded-full bg-chat-accent active:opacity-80"
            >
              <Icon icon={PaperPlaneRight} size={24} color={c.onChatAccent} weight="fill" />
            </Pressable>
          </View>
        </View>
      ) : (
        <View className="flex-row items-end gap-2">
          {showHolding ? (
            <View testID="recording-holding" className="min-h-[52px] flex-1 flex-row items-center rounded-[26px] bg-theirs px-4">
              <View className="h-2.5 w-2.5 rounded-full bg-no" />
              <Text className="ml-2 text-base text-ink" style={{ fontVariant: ['tabular-nums'] }} accessibilityLabel={`Grabando, ${clock(voice.seconds)}`}>
                {clock(voice.seconds)}
              </Text>
              {lockedUnderFinger ? (
                <View className="flex-1 flex-row items-center justify-center">
                  <Icon icon={LockSimple} size={14} color={c.muted} />
                  <Text className="ml-1 text-footnote text-muted">Suelta y sigue grabando</Text>
                </View>
              ) : (
                <Animated.View className="flex-1 flex-row items-center justify-center" style={{ transform: [{ translateX: slide }] }}>
                  <Icon icon={CaretLeft} size={14} color={c.muted} />
                  <Text className="ml-1 text-footnote text-muted">Desliza para cancelar</Text>
                </Animated.View>
              )}
            </View>
          ) : sending ? (
            <View className="min-h-[52px] flex-1 flex-row items-center rounded-[26px] bg-theirs px-4">
              <Text className="text-footnote text-muted">Enviando la nota…</Text>
            </View>
          ) : (
            <View className="flex-1 rounded-[26px] bg-theirs">
            {attached ? <AttachedFiles files={attached.files} onRemove={attached.onRemove} /> : null}
            <View className="min-h-[52px] flex-row items-end">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={emoji ? 'Cerrar emojis' : 'Emojis'}
              onPress={() => setEmoji((e) => !e)}
              hitSlop={6}
              className="h-[52px] w-11 items-center justify-center active:opacity-60"
            >
              <Icon icon={Smiley} size={26} color={c.muted} />
            </Pressable>
            <TextInput
              ref={input}
              accessibilityLabel={placeholder}
              placeholder={placeholder}
              placeholderTextColor={c.muted}
              value={text}
              onChangeText={(t) => {
                typed.current = true;
                change(t);
                if (t.trim()) onTyping?.('typing');
                setHint(false);
                voice.clearError();
              }}
              multiline
              // A web textarea defaults to two rows; start at one, and useGrowingTextarea grows it. Native sizes itself.
              rows={Platform.OS === 'web' ? 1 : undefined}
              autoFocus={autoFocus}
              maxLength={maxLength}
              onKeyPress={(e) => {
                // On a computer, Enter sends and Shift+Enter makes a new line.
                const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
                  (e as unknown as { preventDefault?: () => void }).preventDefault?.();
                  void send();
                }
              }}
              onFocus={() => setEmoji(false)}
              className={`max-h-36 min-h-[52px] flex-1 py-3.5 text-base text-ink ${onAttach ? 'pr-1' : 'pr-4'}`}
              textAlignVertical="center"
            />
            {onAttach ? (
              <View className="flex-row">
                <Pressable accessibilityRole="button" accessibilityLabel="Adjuntar" onPress={() => setSheet(true)} hitSlop={4} className="h-[52px] w-11 items-center justify-center active:opacity-60">
                  <Icon icon={Paperclip} size={26} color={c.muted} />
                </Pressable>
              </View>
            ) : null}
            </View>
            </View>
          )}

          {micMode ? (
            <View>
              {mode === 'holding' ? (
                <View className="absolute -top-16 left-0 right-0 items-center" pointerEvents="none" accessibilityElementsHidden>
                  <View className="items-center rounded-full border border-line bg-card px-2 py-2">
                    <Icon icon={LockSimple} size={16} color={c.muted} />
                    <Icon icon={CaretUp} size={12} color={c.muted} />
                  </View>
                </View>
              ) : null}
              <View
                {...hold.panHandlers}
                accessible
                accessibilityRole="button"
                accessibilityLabel={tags && tags.length > 0 ? `Grabar nota de voz para ${tags.join(' y ')}` : 'Grabar nota de voz'}
                accessibilityHint="Mantén pulsado para grabar y suelta para enviar"
                accessibilityActions={[{ name: 'activate' }]}
                onAccessibilityAction={() => begin(true)}
                // Held, it grows over what is around it, never pushing the chat (a scale takes no room).
                className="h-[52px] w-[52px] items-center justify-center rounded-full bg-chat-accent"
                style={[{ transform: [{ scale: showHolding ? HELD_SCALE : 1 }] }, Platform.OS === 'web' ? ({ cursor: 'pointer', userSelect: 'none', touchAction: 'none' } as object) : null]}
              >
                {sending ? <ActivityIndicator color={c.onChatAccent} /> : <Icon icon={Microphone} size={24} color={c.onChatAccent} weight="fill" />}
              </View>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Enviar"
              accessibilityState={{ disabled: !ready, busy }}
              onPress={ready ? () => void send() : undefined}
              className={`h-[52px] w-[52px] items-center justify-center rounded-full bg-chat-accent ${ready ? '' : 'opacity-30'}`}
            >
              {busy ? <ActivityIndicator color={c.onChatAccent} /> : <Icon icon={ArrowUp} size={24} color={c.onChatAccent} weight="bold" />}
            </Pressable>
          )}
        </View>
      )}
      <Modal testID="attach-modal" visible={sheet} transparent animationType="fade" onRequestClose={() => setSheet(false)} onDismiss={openChosen}>
        <ModalTouch>
          <Pressable style={themed} accessibilityLabel="Cerrar" onPress={() => setSheet(false)} className="flex-1 justify-end bg-black/40 px-3 pb-24">
            <View testID="attach-sheet" className="flex-row justify-around rounded-2xl bg-card px-2 py-4">
              {(
                [
                  ['document', 'Documento', FileText, '#7F77DD'],
                  ['photos', 'Fotos', ImageSquare, '#D4537E'],
                  ['camera', 'Cámara', Camera, '#D85A30'],
                ] as const
              ).map(([kind, label, icon, colour]) => (
                <Pressable
                  key={kind}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  onPress={() => {
                    chosen.current = kind;
                    setSheet(false);
                    if (Platform.OS !== 'ios') openChosen();
                  }}
                  className="items-center active:opacity-60"
                >
                  <View className="h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: colour }}>
                    <Icon icon={icon} size={26} color="#ffffff" weight="fill" />
                  </View>
                  <Text className="mt-1.5 text-footnote text-ink">{label}</Text>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </ModalTouch>
      </Modal>
      {emoji && mode === 'idle' ? (
        <View className="-mx-2 mt-2">
          <EmojiPicker onPick={(e) => change(text + e)} />
        </View>
      ) : null}
    </View>
  );
}

/** What someone who can't write sees instead of the text box, with why («Pide acceso a Ana», «La abrió Ana»). */
export function ReadOnlyComposer({ note }: { note: string | null }) {
  const insets = useSafeAreaInsets();
  const c = usePalette();
  return (
    <View className="px-4 pt-3" style={{ paddingBottom: Math.max(16, insets.bottom) }}>
      <View className="flex-row items-center justify-center rounded-3xl bg-theirs px-4 py-3">
        <Icon icon={Eye} size={18} color={c.muted} weight="regular" />
        <Text className="ml-2 text-center text-footnote text-muted">Solo lectura{note ? `. ${note}` : ''}</Text>
      </View>
    </View>
  );
}

/** In the text box's place while whether the person may write isn't known: its shape as it is read, and why with `onRetry` once it couldn't be. */
export function UnknownComposer({ onRetry }: { onRetry: (() => void) | null }) {
  const insets = useSafeAreaInsets();
  return (
    <View className="px-4 pt-3" style={{ paddingBottom: Math.max(16, insets.bottom) }}>
      <View className="min-h-[52px] flex-row flex-wrap items-center justify-center gap-x-3 rounded-3xl bg-theirs px-4 py-1">
        {onRetry ? (
          <>
            <Text className="shrink text-center text-footnote text-muted">No hemos podido comprobar si puedes escribir aquí.</Text>
            <Button label="Reintentar" variant="plain" size="small" onPress={onRetry} />
          </>
        ) : null}
      </View>
    </View>
  );
}
