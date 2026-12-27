import { type AgentAppearance, type CommentThread, completeMention, type EpisodeComment, mentionQuery, mentionSuggestions, splitMentions } from '@ghostaff/shared';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, type LayoutChangeEvent, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/chat/Avatar';
import { AgentFace } from '@/components/ghost/AgentFace';
import { clock } from '@/components/chat/RecordingBar';
import { ArrowUp, Icon, X } from '@/components/icons';
import { Announced } from '@/components/ui';
import { personColour } from '@/lib/chat';
import { DARK } from '@/lib/palette';
import { player } from '@/lib/player';
import type { GhostId, GhostLook } from '@/lib/team';

// An episode's comments in the full player (escuchar.md, decision 8): each with the minute it is about, which jumps
// there, its answers one level under it, and @names in bold. Written in a box over the keyboard that keeps the minute
// it was opened at, unless taken off, and offers who can be tagged.

const P = DARK;
const SOFT = '#B9BBC8';
const MAX = 2000;

/** What is being written: a comment at a moment, or an answer to someone's. */
export interface Answering {
  parentId: string | null;
  to: string | null;
  atMs: number | null;
}

export interface Tag {
  id: string;
  name: string;
  /** An agent's; null for a person. */
  ghost: GhostId | null;
  /** How the agent is dressed. */
  appearance?: AgentAppearance | null;
}

function Face({ id, name, look, size }: { id: string; name: string; look: GhostLook | null; size: number }) {
  if (!look) return <Avatar name={name} id={id} size={size} />;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: personColour(id) }} className="items-center justify-center overflow-hidden">
      <AgentFace ghost={look.ghost} appearance={look.appearance} size={size * 0.86} />
    </View>
  );
}

function Moment({ ms }: { ms: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Ir al ${clock(Math.floor(ms / 1000))}`} onPress={() => player.jump(ms / 1000)} hitSlop={12} className="rounded-lg px-2 py-0.5 active:opacity-70" style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}>
      <Text style={{ color: P.ink, fontSize: 12, lineHeight: 16, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{clock(Math.floor(ms / 1000))}</Text>
    </Pressable>
  );
}

function Quiet({ label, spoken, onPress }: { label: string; spoken: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }} className="active:opacity-60">
      <Text style={{ color: SOFT, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

function CommentRow({
  comment: c,
  answer = false,
  mine,
  names,
  ghost,
  marked,
  moment,
  sending,
  onAnswer,
  onResend,
  onDelete,
}: {
  comment: EpisodeComment;
  answer?: boolean;
  mine: boolean;
  names: string[];
  ghost: GhostLook | null;
  marked: boolean;
  moment: number | null;
  /** Not stored yet: why it couldn't be, or null while it is on its way; undefined once it is. */
  sending: string | null | undefined;
  onAnswer: () => void;
  onResend: () => void;
  onDelete: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const agent = c.authorKind === 'agent';
  if (c.deletedAt) {
    return (
      <Text testID={`comment-${c.id}`} style={{ color: SOFT, fontSize: 14, lineHeight: 20, fontStyle: 'italic' }}>
        Comentario borrado
      </Text>
    );
  }
  return (
    <View testID={`comment-${c.id}`} className="-mx-2 flex-row gap-2.5 rounded-xl p-2" style={{ backgroundColor: marked ? 'rgba(255,255,255,0.08)' : 'transparent' }}>
      <Face id={c.authorId ?? c.authorName} name={c.authorName} look={agent ? (ghost ?? { ghost: 'base', appearance: null }) : null} size={answer ? 28 : 32} />
      <View className="flex-1" style={{ gap: 3 }}>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text style={{ color: P.ink, fontSize: 14, lineHeight: 20, fontWeight: '700' }}>{c.authorName}</Text>
          {agent ? <Text style={{ color: SOFT, fontSize: 12 }}>agente</Text> : null}
          {moment === null ? null : <Moment ms={moment} />}
        </View>
        {c.state === 'working' ? (
          <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2">
            <ActivityIndicator size="small" color={SOFT} />
            <Text style={{ color: SOFT, fontSize: 15, lineHeight: 20 }}>Contestando…</Text>
          </View>
        ) : (
          // Not on Android: a new window there focuses its first selectable text, and the player would open scrolled to it.
          <Text selectable={Platform.OS !== 'android'} style={{ color: c.state === 'failed' ? SOFT : P.ink, fontSize: 15, lineHeight: 20 }}>
            {splitMentions(c.body, names).map((s, i) => (
              <Text key={i} style={s.mention ? { fontWeight: '700' } : undefined}>
                {s.text}
              </Text>
            ))}
          </Text>
        )}
        {c.state === 'working' ? null : sending === null ? (
          <Text className="mt-1" style={{ color: SOFT, fontSize: 13, lineHeight: 18 }}>
            Enviando…
          </Text>
        ) : sending !== undefined ? (
          <View className="mt-1" style={{ gap: 4 }}>
            <Announced style={{ color: P.no, fontSize: 13, lineHeight: 18 }}>{`No se ha enviado. ${sending}`}</Announced>
            <View className="flex-row items-center gap-5">
              <Quiet label="Reintentar" spoken="Volver a enviar el comentario" onPress={onResend} />
              <Quiet label="Borrar" spoken="Borrar el comentario sin enviar" onPress={onDelete} />
            </View>
          </View>
        ) : asking ? (
          <View className="mt-1 flex-row items-center gap-5">
            <Text style={{ color: P.ink, fontSize: 13 }}>¿Borrar el comentario?</Text>
            <Quiet label="Cancelar" spoken="Cancelar" onPress={() => setAsking(false)} />
            <Quiet label="Borrar" spoken="Sí, borrar el comentario" onPress={onDelete} />
          </View>
        ) : (
          <View className="mt-1 flex-row items-center gap-5">
            <Quiet label="Responder" spoken={`Responder a ${c.authorName}`} onPress={onAnswer} />
            {mine ? <Quiet label="Borrar" spoken="Borrar tu comentario" onPress={() => setAsking(true)} /> : null}
          </View>
        )}
      </View>
    </View>
  );
}

export function Comments({
  threads,
  count,
  loading,
  error,
  onRetry,
  me,
  names,
  ghosts,
  marked,
  momentOf,
  sending,
  at,
  onWrite,
  onAnswer,
  onResend,
  onDelete,
  onPlaced,
}: {
  threads: CommentThread[];
  count: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  me: string | null;
  names: string[];
  ghosts: Record<string, GhostLook>;
  /** The comment a push opened. */
  marked: string | null;
  momentOf: (c: EpisodeComment) => number | null;
  sending: ReadonlyMap<string, string | null>;
  /** Where the episode is, in seconds: the minute a new comment keeps. */
  at: number;
  onWrite: () => void;
  onAnswer: (thread: CommentThread, to: EpisodeComment) => void;
  onResend: (id: string) => void;
  onDelete: (id: string) => void;
  onPlaced: (id: string, y: number) => void;
}) {
  const row = (t: CommentThread, c: EpisodeComment, answer: boolean) => (
    <CommentRow
      key={c.id}
      comment={c}
      answer={answer}
      mine={c.authorKind === 'person' && c.authorId === me}
      names={names}
      ghost={c.authorId ? (ghosts[c.authorId] ?? null) : null}
      marked={c.id === marked}
      moment={momentOf(c)}
      sending={sending.get(c.id)}
      onAnswer={() => onAnswer(t, c)}
      onResend={() => onResend(c.id)}
      onDelete={() => onDelete(c.id)}
    />
  );
  return (
    <View testID="comments" className="rounded-2xl p-4" style={{ backgroundColor: 'rgba(255,255,255,0.07)' }}>
      <Text accessibilityRole="header" className="font-display" style={{ color: P.ink, fontSize: 17, lineHeight: 22 }}>
        Comentarios{count ? <Text style={{ color: SOFT }}>{`  ${count}`}</Text> : null}
      </Text>
      <Pressable
        testID="comment-write"
        accessibilityRole="button"
        accessibilityLabel={`Comentar en el ${clock(at)}`}
        onPress={onWrite}
        className="mb-3 mt-3 min-h-11 flex-row items-center justify-between rounded-full pl-4 pr-2 active:opacity-70"
        style={{ backgroundColor: 'rgba(255,255,255,0.09)' }}
      >
        <Text style={{ color: SOFT, fontSize: 15 }}>Comenta…</Text>
        <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}>
          <Text style={{ color: P.ink, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{clock(at)}</Text>
        </View>
      </Pressable>
      {error ? (
        <View className="mb-2 flex-row flex-wrap items-center gap-3">
          <Announced className="flex-1" style={{ color: P.no, fontSize: 14 }}>
            {error}
          </Announced>
          <Quiet label="Reintentar" spoken="Volver a leer los comentarios" onPress={onRetry} />
        </View>
      ) : null}
      {loading && !threads.length ? <ActivityIndicator color={SOFT} /> : null}
      {threads.map((t) => (
        <View key={t.comment.id} testID={`thread-${t.comment.id}`} onLayout={(e: LayoutChangeEvent) => onPlaced(t.comment.id, e.nativeEvent.layout.y)} style={{ gap: 8, paddingBottom: 14 }}>
          {row(t, t.comment, false)}
          {t.answers.length ? <View style={{ gap: 8, paddingLeft: 42 }}>{t.answers.map((a) => row(t, a, true))}</View> : null}
        </View>
      ))}
    </View>
  );
}

/** Where a comment is written, over the keyboard. */
export function CommentBox({ answering, tags, onSend, onClose, onDropMoment }: { answering: Answering; tags: Tag[]; onSend: (body: string) => void; onClose: () => void; onDropMoment: () => void }) {
  const insets = useSafeAreaInsets();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  // Answering someone else keeps what was typed and the keyboard up.
  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [answering.parentId, answering.to]);
  const query = mentionQuery(text);
  const names = query === null ? [] : mentionSuggestions(query, tags.map((t) => t.name), 4);
  const offered = names.flatMap((n) => tags.find((t) => t.name === n) ?? []);
  const ready = text.trim().length > 0;
  return (
    <View testID="comment-box" style={{ width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(12, insets.bottom + 8) }}>
      {offered.length ? (
        <View accessibilityLabel="Mencionar a" className="mb-2 rounded-2xl px-3.5 py-1" style={{ backgroundColor: P.sunk }}>
          {offered.map((t) => (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              accessibilityLabel={`Mencionar a ${t.name}`}
              onPress={() => {
                setText(completeMention(text, t.name));
                input.current?.focus();
              }}
              className="min-h-[46px] flex-row items-center gap-3 active:opacity-70"
            >
              <Face id={t.id} name={t.name} look={t.ghost ? { ghost: t.ghost, appearance: t.appearance ?? null } : null} size={28} />
              <Text style={{ color: P.ink, fontSize: 15, fontWeight: '600' }}>{t.name}</Text>
              {t.ghost ? <Text style={{ color: SOFT, fontSize: 13 }}>agente</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      <View className="flex-row items-end gap-2">
        <View className="min-h-11 flex-1 flex-row items-center rounded-[22px] pl-4 pr-1" style={{ backgroundColor: P.sunk }}>
          <TextInput
            ref={input}
            testID="comment-input"
            accessibilityLabel={answering.to ? `Respuesta a ${answering.to}` : 'Tu comentario'}
            value={text}
            onChangeText={setText}
            // Left empty, the box goes with the keyboard; with words in it, it waits.
            onBlur={() => {
              if (Platform.OS !== 'web' && !text.trim()) onClose();
            }}
            placeholder={answering.to ? `Responde a ${answering.to}…` : 'Comenta…'}
            placeholderTextColor={SOFT}
            keyboardAppearance="dark"
            multiline
            maxLength={MAX}
            style={{ flex: 1, color: P.ink, fontSize: 16, lineHeight: 21, paddingVertical: 11, maxHeight: 130 }}
          />
          {answering.atMs === null ? null : (
            <Pressable
              testID="comment-moment"
              accessibilityRole="button"
              accessibilityLabel={`En el ${clock(answering.atMs / 1000)}, quitar el minuto`}
              onPress={onDropMoment}
              className="min-h-11 flex-row items-center justify-center px-1 active:opacity-70"
            >
              <View className="flex-row items-center gap-1 rounded-full px-2.5 py-1" style={{ backgroundColor: P.raised }}>
                <Text style={{ color: P.ink, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{clock(answering.atMs / 1000)}</Text>
                <Icon icon={X} size={10} color={P.ink} weight="bold" />
              </View>
            </Pressable>
          )}
        </View>
        <Pressable
          testID="comment-send"
          accessibilityRole="button"
          accessibilityLabel="Enviar el comentario"
          accessibilityState={{ disabled: !ready }}
          disabled={!ready}
          onPress={() => onSend(text.trim())}
          className="h-11 w-11 items-center justify-center rounded-full active:opacity-80"
          style={{ backgroundColor: P.ink, opacity: ready ? 1 : 0.4 }}
        >
          <Icon icon={ArrowUp} size={20} color={P.surface} weight="bold" />
        </Pressable>
      </View>
    </View>
  );
}
