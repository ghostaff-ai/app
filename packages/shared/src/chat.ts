import type { StepItem } from './steps';
// The team chat's shapes and the pure helpers around them (docs/plans/ongoing/
// team-chat.md). Threads and messages live in the database
// (supabase/migrations/20261118000000_team_chat.sql); a message is a list of
// parts in the AI SDK's shape, so the agents can later add tool calls, files or
// decisions beside the text.

import { type Block, blockTitle, drawableBlocks } from './blocks';
import type { GuideStatus } from './guides';

export type MessagePart = { type: 'text'; text: string } | { type: string; [key: string]: unknown };

/**
 * An action the agent proposes in its message: something outside Ghostaff it
 * will do only once an owner approves it (apps/engine/src/actions.ts). The
 * card shows it; the engine runs what it stored, never what the part says.
 */
export interface ActionPart {
  type: 'action';
  actionId: string;
  /** What it will do, in Spanish («Publicar en Instagram»). */
  label: string;
  /** The details a person needs to decide, as readable text. */
  preview: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'rejected';
  /** What came of it: the tool's answer, or its error. */
  result?: string;
  /** Who approved or rejected it. */
  decidedBy?: string;
  /** Who decides it: an owner (absent), or the person who asked, for a routine they make or made (agent-routines.md). */
  decider?: 'owner' | 'requester';
  /** Who asked for it, when that person decides. */
  requestedBy?: string;
  /** The text fields the person who decides may change before approving («Editar»), with their values now. */
  editable?: EditableField[];
  /** It ran after a person changed what the agent drafted (docs/plans/ongoing/model-routing.md). */
  edited?: boolean;
  /** A done settings change that whoever decided it may put back («Deshacer», agent-settings.md). */
  undoable?: boolean;
  /** Who put it back with «Deshacer». */
  undoneBy?: string;
}

/** A text field of an action a person may change before approving it, as the card shows it. */
export interface EditableField {
  /** The tool input's key. */
  field: string;
  /** What the person reads above the box, in Spanish («Respuesta»). */
  label: string;
  value: string;
  /** The most characters it takes. */
  max: number;
  /** A box for paragraphs rather than one line. */
  multiline?: boolean;
}

export function isActionPart(p: MessagePart): p is ActionPart & MessagePart {
  return p.type === 'action' && typeof (p as { actionId?: unknown }).actionId === 'string';
}

/**
 * An agent asking, in its message, for an account it lacks (docs/plans/ongoing/
 * connector-in-chat.md): «Necesito acceso a Notion» and, for an owner, the
 * button that gets it. Once the account is there, the agent goes on
 * (apps/engine/src/accountAsks.ts); the engine trusts its own row, never the part.
 * A type, not an interface, so a part of a message can be one as it is.
 */
export type AccountAskPart = {
  type: 'account_ask';
  askId: string;
  /** The catalogue's id (connectors.ts); absent when the app is not in it. */
  connector?: string;
  /** The app's name as the person reads it. */
  name: string;
  /** Why the agent needs it, in one line. */
  why: string;
  /** What is missing: the account, a working one, this agent's access to it, or an app we can't connect yet. */
  need: 'connect' | 'reconnect' | 'grant' | 'unsupported';
  /** «done» once the account is there and the agent has gone on. */
  status: 'open' | 'done';
  /**
   * One more of an account an organisation may hold several of (a mailbox, mail-from-direccion.md): the agent has
   * one already, so the card connects another and only connecting it lets the agent go on.
   */
  another?: boolean;
  /** Who made it possible, once done. */
  doneBy?: string;
};

export function isAccountAskPart(p: MessagePart): p is AccountAskPart & MessagePart {
  return p.type === 'account_ask' && typeof (p as { askId?: unknown }).askId === 'string';
}

/**
 * A key an agent on our runner needed and could not get (docs/plans/ongoing/secrets-from-the-app.md, slice 3):
 * its row names it (agents.secrets) and nobody has stored it, or the vault lost it. The engine puts it under
 * the run's report; the card reads Claves live to say whether it is stored yet, so the part holds no state.
 * A type, not an interface, so a part of a message can be one as it is.
 */
export type KeyAskPart = {
  type: 'key_ask';
  /** Its name in agents.secrets and Claves: `elevenlabs`. */
  name: string;
  /** What a person reads: the row's label, or one made from the name. */
  label: string;
};

export function isKeyAskPart(p: MessagePart): p is KeyAskPart & MessagePart {
  return p.type === 'key_ask' && typeof (p as { name?: unknown }).name === 'string' && typeof (p as { label?: unknown }).label === 'string';
}

/**
 * A guide in the thread (guides.ts): the card that
 * opens the guide on the app's access. The engine trusts its own row, never the
 * part. A type, not an interface, so a part of a message can be one as it is.
 */
export type GuidePart = {
  type: 'guide';
  guideId: string;
  /** The app's name as the person reads it. */
  app: string;
  /** Why the agent needs access, in one line. */
  why: string;
  status: GuideStatus;
  /** Who finished it, once done. */
  doneBy?: string;
  /** Who turned it down or handed it over. */
  decidedBy?: string;
  /** Why it cannot go on, when blocked. */
  blockedReason?: string;
  /** The catalogue's connector that took over, when handed over: the card shows its connect button. */
  connector?: string;
};

export function isGuidePart(p: MessagePart): p is GuidePart & MessagePart {
  return p.type === 'guide' && typeof (p as { guideId?: unknown }).guideId === 'string';
}

/**
 * Answers a person can give with one tap, under the main agent's question (docs/plans/ongoing/
 * direccion-goes-after-you.md): «Gmail», «Outlook», «Ahora no». A tap sends that text as theirs;
 * the app shows them only under the chat's newest message. A type, not an interface, so a part of
 * a message can be one as it is.
 */
export type QuickRepliesPart = {
  type: 'quick_replies';
  options: string[];
  /** Several can be true at once («¿Qué usas?»): taps mark them and «Enviar» sends them together. */
  multiple?: boolean;
};

/** Two to five answers, each this long at most. */
export const QUICK_REPLIES_MIN = 2;
export const QUICK_REPLIES_MAX = 5;
export const QUICK_REPLY_CHARS = 30;

export function isQuickRepliesPart(p: MessagePart): p is QuickRepliesPart & MessagePart {
  const options = (p as { options?: unknown }).options;
  return p.type === 'quick_replies' && Array.isArray(options) && options.every((o) => typeof o === 'string');
}

/**
 * The answers a person picked, as the one message they send: «Gmail, Outlook y WhatsApp», and what
 * they wrote themselves on the line below, so a pick never stops them saying more.
 */
export function quickAnswer(picked: string[], added = ''): string {
  const extra = added.trim();
  const joined = picked.length > 1 ? `${picked.slice(0, -1).join(', ')} y ${picked[picked.length - 1]}` : (picked[0] ?? '');
  return [joined, extra].filter(Boolean).join('\n');
}

/**
 * Dirección proposing a way in (docs/plans/ongoing/direccion-goes-after-you.md, waysIn.ts): the
 * benefit in its words, «Vamos» and «No, gracias». How it was answered is the space's `ways_in`
 * row, read by the app, not this part.
 */
export type WayInPart = {
  type: 'way_in';
  way: string;
  /** One line, written for this person: «si conectas el correo, cada mañana te digo qué pide respuesta». */
  benefit: string;
};

/** The benefit's length at most. */
export const WAY_BENEFIT_CHARS = 160;

export function isWayInPart(p: MessagePart): p is WayInPart & MessagePart {
  const q = p as { way?: unknown; benefit?: unknown };
  return p.type === 'way_in' && typeof q.way === 'string' && typeof q.benefit === 'string';
}

/**
 * A voice note (docs/plans/ongoing/voice.md): the audio a person recorded, kept
 * in the private «voice-notes» bucket. Once transcribed, a text part follows
 * it with the transcript, which is what the agent and the lists read. A type,
 * not an interface, so a part of a message can be one as it is.
 */
export type VoicePart = {
  type: 'voice';
  /** In the bucket: <org_id>/<thread_id>/<message_id>.<ext>. */
  path: string;
  /** The audio's type, e.g. «audio/mp4». */
  mediaType: string;
  /** How long it lasts, as the app measured it; null when unknown. */
  durationMs: number | null;
  /** «empty» when nobody spoke. */
  transcription: 'pending' | 'done' | 'empty' | 'failed';
  /**
   * How loud it was, as the bubble draws it: up to 64 levels from 0 to 1, from
   * the recorder's metering (chat-like-whatsapp.md). Absent on older notes and
   * where the recorder gives none: the bubble draws a steady one.
   */
  waveform?: number[];
};

/** Up to 64 levels, 0 to 1, as the app sends them: one digit each, `?waveform=0379…`. */
export function waveformFromDigits(raw: unknown): number[] | undefined {
  if (typeof raw !== 'string' || !/^[0-9]{1,64}$/.test(raw)) return undefined;
  return [...raw].map((d) => Number(d) / 9);
}

export function waveformToDigits(levels: number[]): string {
  return levels
    .slice(0, 64)
    .map((l) => String(Math.round(Math.max(0, Math.min(1, l)) * 9)))
    .join('');
}

/**
 * Levels sampled while recording, folded into `bars` (the loudest of each
 * stretch), so a long note and a short one draw the same width.
 */
export function foldLevels(levels: number[], bars = 40): number[] {
  if (levels.length === 0) return [];
  if (levels.length <= bars) return levels;
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * levels.length) / bars);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / bars));
    out.push(Math.max(...levels.slice(from, to)));
  }
  return out;
}

export function isVoicePart(p: MessagePart): p is VoicePart & MessagePart {
  return p.type === 'voice' && typeof (p as { path?: unknown }).path === 'string';
}

/**
 * An audio an agent made in its run on our runner (docs/decisions/agent-audio.md):
 * La Mesa's episode, a Productor draft. Kept in the «voice-notes» bucket beside
 * the voice notes and played with the same player; unlike a voice note it has
 * a title and no transcript.
 */
export type AudioPart = {
  type: 'audio';
  /** In the bucket: <org_id>/<thread_id>/<message_id>.<ext>. */
  path: string;
  /** «audio/mpeg» or «audio/mp4». */
  mediaType: string;
  /** Null when unknown: the player learns it once the audio has loaded. */
  durationMs: number | null;
  /** The file's name without its extension, as the agent named it. */
  title: string;
};

export function isAudioPart(p: MessagePart): p is AudioPart & MessagePart {
  return p.type === 'audio' && typeof (p as { path?: unknown }).path === 'string' && typeof (p as { title?: unknown }).title === 'string';
}

/** How an agent's audio reads to an agent: it can't hear it, only know it was there. */
export function audioLines(parts: MessagePart[]): string[] {
  return parts.filter(isAudioPart).map((p) => `(Audio: ${p.title})`);
}

/**
 * A decision an agent asked for in its message (docs/decisions/decision-model.md,
 * decision 5): the card shows the decision row, answered from there or from the deck.
 * The question is kept so the message reads even before the row loads.
 */
export type DecisionPart = {
  type: 'decision';
  decisionId: string;
  question: string;
};

export function isDecisionPart(p: MessagePart): p is DecisionPart & MessagePart {
  return p.type === 'decision' && typeof (p as { decisionId?: unknown }).decisionId === 'string';
}

/**
 * Blocks an agent draws in its message (sede-and-trays.md, decision 7): numbers clearer as a chart
 * than as six bullets, drawn inside its bubble by the same pieces as a photo's and a decision's. An
 * app that doesn't know this part leaves it out, and the message's text still says the conclusion.
 */
export type BlocksPart = {
  type: 'blocks';
  blocks: Block[];
};

/** The blocks one message carries at most. */
export const MESSAGE_BLOCKS = 4;

export function isBlocksPart(p: MessagePart): p is BlocksPart & MessagePart {
  return p.type === 'blocks' && Array.isArray((p as { blocks?: unknown }).blocks);
}

/** The blocks of a message this app can draw: those of a newer engine's kinds are left out. */
export function messageBlocks(parts: MessagePart[]): Block[] {
  return parts.filter(isBlocksPart).flatMap((p) => drawableBlocks(p.blocks));
}

/** How an agent's drawn blocks read to an agent: it sees their titles, not the drawing. */
export function blocksLines(parts: MessagePart[]): string[] {
  const titles = parts.filter(isBlocksPart).flatMap((p) => drawableBlocks(p.blocks).map((b) => `«${blockTitle(b)}»`));
  return titles.length ? [`(Dibujado debajo: ${titles.join(', ')})`] : [];
}

/**
 * The record's files an agent's answer comes from (agent-memory.md decision 17, «Pregunta»), checked by
 * the engine to exist in the record's copy, and what the record doesn't hold when it doesn't hold the
 * answer. The app opens each file; an app that doesn't know this part leaves it out.
 */
export type SourcesPart = {
  type: 'sources';
  paths: string[];
  /** What the record doesn't hold, in one line, when the answer isn't (all) there. */
  missing?: string;
};

/** The files one message cites at most. */
export const MESSAGE_SOURCES = 8;

export function isSourcesPart(p: MessagePart): p is SourcesPart & MessagePart {
  return p.type === 'sources' && Array.isArray((p as { paths?: unknown }).paths);
}

/** A message's sources as the app shows them; null when it has none. Tolerant of a newer engine's shape. */
export function messageSources(parts: MessagePart[]): { paths: string[]; missing: string | null } | null {
  const found = parts.find(isSourcesPart);
  if (!found) return null;
  const paths = found.paths.filter((x): x is string => typeof x === 'string' && x.length > 0);
  const missing = typeof found.missing === 'string' && found.missing.trim() ? found.missing.trim() : null;
  return paths.length || missing ? { paths, missing } : null;
}

/** How a message's sources read to an agent later in the conversation. */
export function sourcesLines(parts: MessagePart[]): string[] {
  const s = messageSources(parts);
  if (!s) return [];
  return [...(s.paths.length ? [`(Fuentes: ${s.paths.join(', ')})`] : []), ...(s.missing ? [`(No está en el registro: ${s.missing})`] : [])];
}

/** A decision a person asks its agent about («Preguntar», decision 7) or answers in words, quoted above those words. */
export type DecisionQuotePart = {
  type: 'decision_quote';
  decisionId: string;
  question: string;
  /** The words are its answer (post_answer_words, in the database), which wakes the agent by itself. */
  answer?: true;
  /** What was chosen beside the words; absent when the words alone are the answer. */
  chose?: string;
  /** The answer was taken back: the message holds no words and no chat shows it. */
  undone?: true;
};

export function isDecisionQuotePart(p: MessagePart): p is DecisionQuotePart & MessagePart {
  return p.type === 'decision_quote' && typeof (p as { decisionId?: unknown }).decisionId === 'string';
}

/** Whether a message is the words of a decision's answer: the agent goes on from the answer, not from the message. */
export const isAnswerMessage = (m: Pick<ChatMessage, 'parts'>): boolean => m.parts.some((p) => isDecisionQuotePart(p) && p.answer === true);

/** Whether it is those of an answer taken back, which no chat shows. */
export const isUndoneAnswer = (m: Pick<ChatMessage, 'parts'>): boolean => m.parts.some((p) => isDecisionQuotePart(p) && p.undone === true);

/**
 * The block an agent proposes for its photo, which a person writes to it about (card-screen.md,
 * PRs 2 and 3), quoted above their words. The title is the proposal as they saw it.
 */
export type ProposalQuotePart = {
  type: 'proposal_quote';
  agentId: string;
  title: string;
};

export function isProposalQuotePart(p: MessagePart): p is ProposalQuotePart & MessagePart {
  return p.type === 'proposal_quote' && typeof (p as { title?: unknown }).title === 'string';
}

export interface ChatMessage {
  id: string;
  threadId: string;
  authorKind: 'person' | 'agent';
  authorUserId: string | null;
  authorAgentId: string | null;
  /** How the author signs, kept if they leave. */
  authorName: string;
  parts: MessagePart[];
  /** An agent's reply is «working» while it is written, then «done» (or «failed»). */
  state: 'working' | 'done' | 'failed';
  /** What the agent did, one plain line per step (for app builds from before `stepItems`). */
  steps: string[];
  /** The same steps with their kind and what each looked at (steps.ts); null on a message from before. */
  stepItems?: StepItem[] | null;
  /** The routine that started this answer (agent-routines.md): the chat says so above it. */
  routineId?: string | null;
  /** An agent's reply: the person's message it answers (group-chat-per-agent.md, decision 5). */
  replyTo?: string | null;
  /** Its author changed its words (within 15 minutes, chat-like-whatsapp.md phase 2). */
  editedAt?: string | null;
  /** Deleted for everyone: «Se eliminó este mensaje» stays in its place. */
  deletedAt?: string | null;
  /**
   * A reply waiting for an AI account to come back (paused_replies.sql): when it tries again. Still
   * «working», but nothing is being done meanwhile, so the app doesn't draw it at work.
   */
  retryAt?: string | null;
  /** An agent's reply someone stopped while it was written (stop_reply): «done», with the words it had. */
  stoppedAt?: string | null;
  /**
   * On General's short version of an agent's answer (general-chat.md, decision 8): the message passed on to the
   * agent's chat, and the answer there it was made from last, once there is one.
   */
  shortOf?: string | null;
  shortAnswer?: string | null;
  /** How much an agent's message matters to people (agent_ping_levels.sql): `te_necesita` waits for someone. */
  ping?: string | null;
  /** It came with another app's chat, not written here (chat-import.md): «telegram:<chat>:<message>». */
  importKey?: string | null;
  createdAt: string;
}

/**
 * The message a reply quotes, as a snapshot of when it was written
 * (chat-like-whatsapp.md, phase 2): before the reply's own words.
 */
export type QuotePart = {
  type: 'quote';
  messageId: string;
  authorName: string;
  kind: 'text' | 'voice';
  text: string;
  /** What it carries besides its words; absent when it is only words, and on quotes no longer traceable. */
  about?: QuoteAbout;
};

/** The main thing a quoted message carries, enough to show it small: a photo, a file, an audio, a decision. */
export type QuoteAbout = {
  /** The type of the part it stands for: `document`, `voice`, `decision`… */
  type: string;
  /** What a person knows it by: a file's name, an audio's title, a decision's question. */
  name?: string;
  /** A file's path in the bucket `documents`, for its thumbnail. */
  path?: string;
  mediaType?: string;
  durationMs?: number;
  /** How many files it carries, when more than one. */
  count?: number;
};

/** What a quote can stand for, the most telling first. The database's quote_about keeps the same order. */
const ABOUT_TYPES = ['document', 'voice', 'audio', 'decision', 'action', 'blocks', 'guide', 'account_ask', 'key_ask', 'way_in', 'navegador'];

/** What a message carries besides its words, as the database's quote_about snapshots it (quoteParts.db.test.ts compares them). */
export function quoteAbout(parts: MessagePart[]): QuoteAbout | undefined {
  const type = ABOUT_TYPES.find((t) => parts.some((p) => p.type === t));
  if (!type) return undefined;
  const p = parts.find((x) => x.type === type) as Record<string, unknown>;
  const block = (Array.isArray(p.blocks) ? p.blocks[0] : undefined) as { title?: unknown } | undefined;
  const about: QuoteAbout = { type };
  const name = [p.label, p.name, p.title, p.question, p.app, p.benefit, p.motivo, block?.title].find((n) => typeof n === 'string');
  if (typeof name === 'string') about.name = [...name].slice(0, 200).join('');
  if (type === 'document') {
    if (typeof p.path === 'string') about.path = p.path;
    if (typeof p.mediaType === 'string') about.mediaType = p.mediaType;
    const count = parts.filter((x) => x.type === type).length;
    if (count > 1) about.count = count;
  }
  if (typeof p.durationMs === 'number') about.durationMs = p.durationMs;
  return about;
}

/** How a reply quotes a message, as the database's quote_part writes it. */
export function quotePart(m: Pick<ChatMessage, 'id' | 'authorName' | 'parts'>): QuotePart {
  const about = quoteAbout(m.parts);
  return {
    type: 'quote',
    messageId: m.id,
    authorName: m.authorName,
    kind: m.parts.some((p) => p.type === 'voice') ? 'voice' : 'text',
    text: messageText(m.parts),
    ...(about ? { about } : {}),
  };
}

export const isPhotoType = (mediaType: string | undefined) => /^image\/(jpeg|png|webp|gif)$/.test(mediaType ?? '');

/** What a quoted message carries, in words: «Foto», «factura.pdf y 2 más», «Decisión: ¿Pagamos?». */
export function aboutLabel(a: QuoteAbout): string {
  const named = (noun: string) => (a.name ? `${noun}: ${a.name}` : noun);
  switch (a.type) {
    case 'document': {
      const more = (a.count ?? 1) - 1;
      return `${isPhotoType(a.mediaType) ? 'Foto' : (a.name ?? 'Archivo')}${more > 0 ? ` y ${more} más` : ''}`;
    }
    case 'voice':
      return 'Nota de voz';
    case 'audio':
      return a.name ?? 'Audio';
    case 'decision':
      return named('Decisión');
    case 'action':
      return named('Propuesta');
    case 'blocks':
      return a.name ?? 'Titulares';
    case 'guide':
      return named('Guía');
    case 'account_ask':
      return named('Conectar');
    case 'key_ask':
      return named('Clave');
    case 'navegador':
      return named('Navegador');
    default:
      return a.name ?? 'Mensaje';
  }
}

export function isQuotePart(p: MessagePart): p is QuotePart & MessagePart {
  return p.type === 'quote' && typeof (p as { messageId?: unknown }).messageId === 'string';
}

/**
 * A file sent in a chat (chat-like-whatsapp.md, phase 3; the shape business-brain.md
 * planned): a photo or a document in the private bucket `documents`, at
 * <org>/<thread>/<message>/<name>. Photos carry their size in pixels.
 */
export type DocumentPart = {
  type: 'document';
  path: string;
  mediaType: string;
  name: string;
  size: number;
  width?: number;
  height?: number;
};

export function isDocumentPart(p: MessagePart): p is DocumentPart & MessagePart {
  return p.type === 'document' && typeof (p as { path?: unknown }).path === 'string';
}

/**
 * How a file reads where it can't be shown (an agent's turn, a list): its name, kind and size, and
 * with `link` where it opens (documentLink), so a note that files it can link the original.
 */
export function fileLine(p: { name: string; mediaType: string; size: number }, link?: string): string {
  const kb = p.size < 1024 * 1024 ? `${Math.max(1, Math.round(p.size / 1024))} kB` : `${(p.size / 1024 / 1024).toFixed(1)} MB`;
  return `[Archivo: ${p.name} (${p.mediaType}, ${kb})${link ? `, su enlace: ${link}` : ''}]`;
}

/**
 * How a note of the memory or a reply links a file sent in the chat, and the app opens it: the
 * prefix and the file's path in the bucket `documents`, `<org>/<thread>/<message>/<name>`. Whoever
 * may read its chat opens it, and every member once a note of the organisation's memory links it
 * whole (supabase/migrations/20261209700000_filed_documents.sql).
 */
export const DOCUMENT_LINK_PREFIX = '/documentos/';

export const documentLink = (path: string) => `${DOCUMENT_LINK_PREFIX}${path}`;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const DOCUMENT_PATH = new RegExp(`^${UUID}/${UUID}/${UUID}/[^/\\s]+$`);

/** The file's path in the bucket from a link to it; null for anything else. */
export function documentPath(href: string): string | null {
  if (!href.startsWith(DOCUMENT_LINK_PREFIX)) return null;
  const path = href.slice(DOCUMENT_LINK_PREFIX.length);
  return DOCUMENT_PATH.test(path) ? path : null;
}

/** The files a note links, in order, each once, with the link's text as its name. */
export function documentLinks(markdown: string): Array<{ name: string; path: string }> {
  const seen = new Map<string, string>();
  for (const [, name, href] of markdown.matchAll(/\[([^\]\n]+)\]\((\/documentos\/[^)\s]+)\)/g)) {
    const path = documentPath(href!);
    if (path && !seen.has(path)) seen.set(path, name!.trim());
  }
  return [...seen].map(([path, name]) => ({ name, path }));
}

/** A message forwarded to an agent from another chat: what it said, who said it, where and when. */
export type ForwardPart = Omit<QuotePart, 'type'> & { type: 'forward'; from: string; at: string };

export function isForwardPart(p: MessagePart): p is ForwardPart & MessagePart {
  return p.type === 'forward' && typeof (p as { messageId?: unknown }).messageId === 'string';
}

/**
 * What was being said in General just before a mention passed on to an agent's chat (general-chat.md, decision 8), as
 * the agent reads it. The app draws nothing for it: the people were there.
 */
export type SaidBeforePart = {
  type: 'said_before';
  from: string;
  /** A comment on an episode (escuchar.md, decision 8); absent for General. */
  where?: 'episode';
  text: string;
  /** The links people wrote in it, apart from any an agent did: the ones an agent may open (links.ts). */
  links?: string[];
};

export function isSaidBeforePart(p: MessagePart): p is SaidBeforePart & MessagePart {
  return p.type === 'said_before' && typeof (p as { text?: unknown }).text === 'string';
}

/** A person's reaction to a message: one each, as in WhatsApp. */
export interface Reaction {
  messageId: string;
  userId: string;
  emoji: string;
}

/** A message's reactions as the chips under it show them: each emoji with how many, and whether one is yours; most first. */
export function reactionChips(reactions: Reaction[], me?: string): Array<{ emoji: string; count: number; mine: boolean }> {
  const by = new Map<string, { emoji: string; count: number; mine: boolean }>();
  for (const r of reactions) {
    const chip = by.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    chip.count += 1;
    chip.mine ||= r.userId === me;
    by.set(r.emoji, chip);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

/** A thread as the lists show it: its last message and whether it waits for you. */
export interface ChatThread {
  id: string;
  /** An agent's chat, or General: the people's chat, one per organisation, with no agent (general-chat.md). */
  kind: 'agent' | 'general';
  agentId: string | null;
  title: string;
  createdAt: string;
  lastMessageAt: string;
  lastAuthor: string | null;
  lastText: string | null;
  /** When the newest message is a voice note, its length: General's row says «Nota de voz · 0:38», not its transcript. */
  lastVoiceMs: number | null;
  unread: boolean;
}

export interface OrgMember {
  userId: string;
  displayName: string;
  role: 'owner' | 'member';
}

/** The text of a message: its text parts, joined. */
export function messageText(parts: MessagePart[]): string {
  return parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n\n');
}

export type TextSegment = { text: string; mention: boolean };

/**
 * Splits a message into plain text and @mentions of the given names (people
 * and agents), longest name first so «@Ana María» wins over «@Ana». Matching
 * ignores case; a mention must start the text or follow a space, and end
 * before a letter or digit.
 */
export function splitMentions(text: string, names: string[]): TextSegment[] {
  const sorted = [...new Set(names.filter((n) => n.trim()))].sort((a, b) => b.length - a.length);
  if (sorted.length === 0) return text ? [{ text, mention: false }] : [];
  const escaped = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(^|\\s)(@(?:${escaped.join('|')}))(?![\\p{L}\\p{N}])`, 'giu');
  const out: TextSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const lead = m[1] ?? '';
    const name = m[2] ?? '';
    const start = (m.index ?? 0) + lead.length;
    if (start > last) out.push({ text: text.slice(last, start), mention: false });
    out.push({ text: name, mention: true });
    last = start + name.length;
  }
  if (last < text.length) out.push({ text: text.slice(last), mention: false });
  return out;
}

/** The half-typed name after an @ at the end of the text, or null when the person isn't mentioning anyone. */
export function mentionQuery(textBeforeCursor: string): string | null {
  const m = /(?:^|\s)@([\p{L}\p{N} ]{0,30})$/u.exec(textBeforeCursor);
  const q = m?.[1];
  if (q === undefined) return null;
  // Two spaces in a row end it; one could still be inside a two-word name.
  return q.includes('  ') ? null : q;
}

/**
 * The names a text tags when it is nothing but @mentions («@Secretaría
 * @Finanzas»): what a voice note recorded next carries (general-chat.md,
 * decision 6). Null when the text says anything else; empty when it is empty.
 */
export function onlyMentions(text: string, names: string[]): string[] | null {
  const segments = splitMentions(text.trim(), names);
  if (segments.some((s) => !s.mention && s.text.trim() !== '')) return null;
  const key = (n: string) => n.toLocaleLowerCase('es');
  const tagged = segments.filter((s) => s.mention).map((s) => key(s.text.slice(1)));
  return [...new Set(names)].filter((n) => tagged.includes(key(n)));
}

/** The names that start with what was typed after the @, at most `limit`. */
export function mentionSuggestions(query: string, names: string[], limit = 5): string[] {
  const q = query.trim().toLocaleLowerCase('es');
  return [...new Set(names)].filter((n) => n.toLocaleLowerCase('es').startsWith(q)).slice(0, limit);
}

/** Replaces the half-typed @query at the end of `before` with the full name and a space. */
export function completeMention(before: string, name: string): string {
  return before.replace(/@([\p{L}\p{N} ]{0,30})$/u, `@${name} `);
}
