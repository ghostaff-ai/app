import { type Agent, type ChatMessage, type ChatThread, isAudioPart, isVoicePart } from '@ghostaff/shared';
import { MONTHS_LONG, shortDate, todayIso } from './format';
import type { Scheme } from './palette';
import type { Track } from './player';

// The team chat's small rules for the screens (docs/plans/ongoing/team-chat.md).

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** When a thread last moved: `10:42` today, `ayer`, the weekday this week, else `7 nov`. */
export function shortTime(iso: string, now = new Date()): string {
  const t = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  const days = Math.round((Date.parse(todayIso(now)) - Date.parse(todayIso(t))) / 86_400_000);
  if (days <= 0) return `${p(t.getHours())}:${p(t.getMinutes())}`;
  if (days === 1) return 'ayer';
  if (days < 7) return WEEKDAYS[t.getDay()] ?? shortDate(todayIso(t));
  return shortDate(todayIso(t));
}

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/**
 * The pill between days in a chat, as WhatsApp says it (chat-like-whatsapp.md):
 * «Hoy», «Ayer», the weekday within the week, then «12 de noviembre», with the
 * year when it isn't this one. In the phone's own time.
 */
export function dayLabel(iso: string, now = new Date()): string {
  const t = new Date(iso);
  const days = Math.round((Date.parse(todayIso(now)) - Date.parse(todayIso(t))) / 86_400_000);
  if (days <= 0) return 'Hoy';
  if (days === 1) return 'Ayer';
  if (days < 7) return DAYS[t.getDay()] ?? '';
  const date = `${t.getDate()} de ${MONTHS_LONG[t.getMonth()]}`;
  return t.getFullYear() === now.getFullYear() ? date : `${date} de ${t.getFullYear()}`;
}

/**
 * Each person's colour in a group, the same on every screen: `fill` under white initials, and its tone where it is
 * their name, by day and after dark, legible on a bubble and on a quote inside one (__tests__/contrast.test.ts).
 */
export const PERSON_COLOURS: ReadonlyArray<{ fill: string } & Record<Scheme, string>> = [
  { fill: '#188562', light: '#13674D', dark: '#2DA57F' },
  { fill: '#3078C0', light: '#255D95', dark: '#4B96E0' },
  { fill: '#C34C74', light: '#973B59', dark: '#DB7094' },
  { fill: '#A66814', light: '#7F5010', dark: '#C28633' },
  { fill: '#716AC5', light: '#585298', dark: '#8F88E1' },
  { fill: '#C3512B', light: '#983F22', dark: '#DE7552' },
  { fill: '#3A8080', light: '#2D6363', dark: '#5D9D9D' },
  { fill: '#54821D', light: '#416516', dark: '#6EA031' },
];

function colourOf(key: string) {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PERSON_COLOURS[h % PERSON_COLOURS.length] ?? PERSON_COLOURS[0]!;
}

/** A person's colour as a fill: their avatar, a quote's bar, a cover without a picture. */
export const personColour = (key: string): string => colourOf(key).fill;

/** A person's colour as words: their name. */
export const personNameColour = (key: string, scheme: Scheme): string => colourOf(key)[scheme];

/** `10:42`: when a message was written, in the phone's own time, inside its bubble. */
export function timeOf(iso: string): string {
  const t = new Date(iso);
  return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}

/** One row of a chat's list: a day's pill, where the unread begin, or a message. */
export type ChatRow =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'unread'; key: string; count: number }
  | {
      kind: 'message';
      key: string;
      message: ChatMessage;
      /** The first of a run by the same author: it carries the tail and, in a group, the name. */
      first: boolean;
      /** Arrived since the person last read the chat. */
      unread: boolean;
    };

/** Same author, same day, within five minutes: one run, as WhatsApp groups them. */
function sameRun(prev: ChatMessage, m: ChatMessage): boolean {
  const same = prev.authorKind === m.authorKind && (prev.authorUserId ?? prev.authorAgentId) === (m.authorUserId ?? m.authorAgentId) && prev.authorName === m.authorName;
  return same && todayIso(new Date(prev.createdAt)) === todayIso(new Date(m.createdAt)) && Date.parse(m.createdAt) - Date.parse(prev.createdAt) <= 5 * 60_000;
}

/**
 * A chat's messages as the list draws them: a pill where each day starts, and
 * «N mensajes sin leer» before the first message someone else wrote after
 * `readAt` (the person's read mark when the chat opened; none, nothing unread).
 */
export function chatRows(messages: ChatMessage[], opts: { me?: string; readAt?: string | null; now?: Date } = {}): ChatRow[] {
  const rows: ChatRow[] = [];
  // An imported message is history, whatever its date.
  const isNew = (m: ChatMessage) => !!opts.readAt && !m.importKey && Date.parse(m.createdAt) > Date.parse(opts.readAt) && !(m.authorKind === 'person' && m.authorUserId === opts.me);
  const firstNew = opts.readAt ? messages.findIndex(isNew) : -1;
  const unreadCount = firstNew < 0 ? 0 : messages.slice(firstNew).filter(isNew).length;
  messages.forEach((m, i) => {
    const prev = messages[i - 1];
    const day = todayIso(new Date(m.createdAt));
    if (!prev || todayIso(new Date(prev.createdAt)) !== day) rows.push({ kind: 'day', key: `day-${day}`, label: dayLabel(m.createdAt, opts.now) });
    if (i === firstNew) rows.push({ kind: 'unread', key: 'unread', count: unreadCount });
    rows.push({ kind: 'message', key: m.id, message: m, first: !prev || i === firstNew || !sameRun(prev, m), unread: firstNew >= 0 && i >= firstNew && isNew(m) });
  });
  return rows;
}

/** The day pill a row sits under: the label of the nearest day row at or above it; null above the first. */
export function dayOfRow(rows: ChatRow[], index: number): string | null {
  for (let i = Math.min(index, rows.length - 1); i >= 0; i--) {
    const r = rows[i];
    if (r?.kind === 'day') return r.label;
  }
  return null;
}

/**
 * Which audio plays after which, as in WhatsApp (lib/playback.ts): within a message its audios in order,
 * and the last one of a message hands over to the first of the very next message, if that one has any.
 * A message with none in between, or a deleted one, ends the run. The same audio twice (a path that
 * comes back) never links to one that would lead back to it, nor to itself: the run ends there instead
 * of playing round for ever. The first link of a path is the one it keeps.
 */
export function audioChain(messages: ChatMessage[]): Map<string, string> {
  const next = new Map<string, string>();
  const leadsTo = (from: string, to: string) => {
    for (let at: string | undefined = from; at !== undefined; at = next.get(at)) if (at === to) return true;
    return false;
  };
  const link = (from: string | null, to: string | undefined) => {
    if (from && to && !next.has(from) && !leadsTo(to, from)) next.set(from, to);
  };
  let before: string | null = null;
  for (const m of messages) {
    const paths = m.deletedAt ? [] : m.parts.flatMap((p) => (isVoicePart(p) || isAudioPart(p) ? [p.path] : []));
    link(before, paths[0]);
    paths.forEach((p, i) => link(p, paths[i + 1]));
    before = paths[paths.length - 1] ?? null;
  }
  return next;
}

/** A chat's audio as the player shows it: its title (an agent's audio's own, else «Nota de voz») and who made it. */
export function audioTrack({ path, durationMs, title = 'Nota de voz', author, authorId }: { path: string; durationMs: number | null; title?: string; author?: string; authorId?: string | null }): Track {
  return { path, title, subtitle: author ?? 'Ghostaff', coverColour: personColour(author ?? title), durationMs, ...(authorId ? { person: { id: authorId, name: author ?? title } } : {}) };
}

/** Every audio of a chat, by path, as the player shows it (the same as its bubble's, AudioClip). */
export function audioTracks(messages: ChatMessage[]): Map<string, Track> {
  const tracks = new Map<string, Track>();
  for (const m of messages) {
    if (m.deletedAt) continue;
    for (const p of m.parts) {
      if (isVoicePart(p)) tracks.set(p.path, audioTrack({ path: p.path, durationMs: p.durationMs, author: m.authorName, authorId: m.authorUserId }));
      else if (isAudioPart(p)) tracks.set(p.path, audioTrack({ path: p.path, durationMs: p.durationMs, title: p.title, author: m.authorName }));
    }
  }
  return tracks;
}

/** Whether each message shows its author: not when it follows the same author within five minutes. */
export function showAuthors(messages: ChatMessage[]): boolean[] {
  return messages.map((m, i) => {
    const prev = messages[i - 1];
    if (!prev) return true;
    const same = prev.authorKind === m.authorKind && (prev.authorUserId ?? prev.authorAgentId) === (m.authorUserId ?? m.authorAgentId) && prev.authorName === m.authorName;
    return !same || Date.parse(m.createdAt) - Date.parse(prev.createdAt) > 5 * 60_000;
  });
}

/** How long a silenced chat stays quiet, said short: «para siempre», «hasta las 18:30», «hasta el 19 dic». */
export function silencedFor(until: string | null, now = new Date()): string {
  if (until === null) return 'para siempre';
  const t = new Date(until);
  if (todayIso(t) === todayIso(now)) return `hasta las ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
  return `hasta el ${shortDate(todayIso(t))}`;
}

/**
 * General's chat for Equipo (general-chat.md): the people's chat, pinned
 * first, once the organisation has someone to talk to (two people or more).
 * Alone there is nobody, so no row; the same in a company and a personal space.
 */
export function generalChat(threads: ChatThread[], people: number): ChatThread | null {
  if (people < 2) return null;
  return threads.find((t) => t.kind === 'general') ?? null;
}

/** A voice note's length as WhatsApp shows it: `0:38`, `12:05`. */
export function noteLength(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * A message's text as one plain line for a preview: agents answer in Markdown, and a preview
 * showing «[horario](/memoria/horario.md)» or «**Holded**» reads as code. Links keep their words,
 * emphasis, headings, quotes and list marks go, and line breaks become spaces.
 */
export function plainLine(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s.,;:!?)]|$)/g, '$1$2')
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** General's last line: «Ana: Nota de voz · 0:38» for a voice note (its transcript stays folded), else «Ana: hola». */
export function generalLastLine(t: ChatThread): string | null {
  const said = t.lastVoiceMs !== null ? `Nota de voz · ${noteLength(t.lastVoiceMs)}` : t.lastText ? plainLine(t.lastText) : null;
  if (!said) return null;
  return t.lastAuthor ? `${t.lastAuthor}: ${said}` : said;
}

/** The ids of the agents among `names` (a voice note's tags; people's names are left out). */
export function agentIdsNamed(agents: Agent[], names: string[]): string[] {
  const key = (n: string) => n.toLocaleLowerCase('es');
  const wanted = new Set(names.map(key));
  return agents.filter((a) => wanted.has(key(a.name))).map((a) => a.id);
}

/** «Álvaro está escribiendo…», «Álvaro y Bea están grabando un audio…»: the header's line while others type. */
export function typingLine(others: Array<{ name: string; kind: 'typing' | 'recording' }>): string | null {
  if (others.length === 0) return null;
  const names = others.map((o) => o.name || 'Alguien');
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
  const recording = others.every((o) => o.kind === 'recording');
  const verb = others.length === 1 ? (recording ? 'está grabando un audio' : 'está escribiendo') : recording ? 'están grabando un audio' : 'están escribiendo';
  return `${who} ${verb}…`;
}

/** The first web link in a text, for its preview. */
export function firstLink(text: string): string | null {
  return text.match(/https?:\/\/[^\s<>"')]+/)?.[0]?.replace(/[.,;:!?]+$/, '') ?? null;
}

/** One emoji: a pictograph (with its modifiers and joiners) or a flag, i.e. a pair of regional indicators. */
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})/u;
const GRAPHEME = /\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*|\P{M}\p{M}*/gu;

/** Splits a text into user-perceived characters; Hermes may lack Intl.Segmenter, so a regex stands in. */
function graphemes(text: string): string[] {
  const Segmenter = (Intl as { Segmenter?: new (locale?: string, options?: { granularity: 'grapheme' }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  if (Segmenter) return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment);
  return text.match(GRAPHEME) ?? [];
}

/** A text of one to three emoji and nothing else but whitespace (even between them): WhatsApp draws it big, without a bubble. */
export function emojiOnly(text: string): boolean {
  const parts = graphemes(text.replace(/\s+/g, ''));
  return parts.length >= 1 && parts.length <= 3 && parts.every((g) => EMOJI.test(g));
}

/** General's header line: the other people by name, then «tú», then how many agents are in the group. */
export function groupSubtitle(others: string[], agents: number): string {
  const parts = [...others, 'tú'];
  if (agents > 0) parts.push(`${agents} ${agents === 1 ? 'agente' : 'agentes'}`);
  const last = parts.pop() as string;
  const line = parts.length ? `${parts.join(', ')} y ${last}` : last;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** A run's summary, or a message, as one plain line: its first paragraph, without markdown marks. */
export function firstLine(text: string): string {
  const para = text.trim().split(/\n\s*\n/)[0] ?? '';
  return para.replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim();
}

/** The longest sentence a card shows: it is never cut short on screen, so a longer one is cut here, between words. */
const MAX_SENTENCE = 220;
/** A first sentence shorter than this («Hecho.») says little alone: the next one comes with it. */
const MIN_SENTENCE = 25;

/**
 * What a message says first, as whole sentences without Markdown: its first paragraph's first
 * sentence, passing over a line that is only a title («📧 Correo importante»).
 */
export function firstSentence(text: string): string {
  const lines = text.split('\n').map(plainLine).map((l) => l.replace(/^[•·–—]\s*/, '')).filter(Boolean);
  const line = lines.find((l, i) => i === lines.length - 1 || l.length > 40 || /[.!?…]$/.test(l)) ?? '';
  let said = '';
  // A full stop ends a sentence only before a new one: not in «3.298» nor in «p. ej. esto».
  for (const s of line.split(/(?<=[.!?…])\s+(?=[A-ZÁÉÍÓÚÑÜ¿¡«"(\d])/)) {
    if (said.length >= MIN_SENTENCE) break;
    said = said ? `${said} ${s}` : s;
  }
  if (said.length <= MAX_SENTENCE) return said;
  return `${said.slice(0, MAX_SENTENCE).replace(/\s+\S*$/, '')}…`;
}

/**
 * A message of yours on screen from the moment you send it, before the database has it: its id says so until
 * post_message answers with the real one, which takes its place (or it goes, if sending failed).
 */
export const SENDING = 'sending:';
export const isSending = (m: ChatMessage) => m.id.startsWith(SENDING);

/**
 * A file or a voice note's path while it is still being sent: on the phone (a `file:`/`content:` uri, the web's
 * `blob:`), or nowhere to show yet (`sending:`). A bubble draws it from there, never from the bucket.
 */
export const isLocalPath = (path: string) => /^(sending:|file:|content:|blob:|ph:|data:)/.test(path);
