// A mention in General is answered in the agent's own chat (docs/plans/ongoing/general-chat.md, decision 8): what is
// passed on there. The database writes it with General's short message (pass_to_agent) and keeps that one up to date
// from the agent's answers (20261222300000_general_short_answers.sql).

import { type ChatMessage, type DocumentPart, type ForwardPart, isDocumentPart, isQuotePart, isSaidBeforePart, isVoicePart, type MessagePart, messageText, type SaidBeforePart } from '@ghostaff/shared';
import { bodyOf, personOf, quotedLine } from './context';
import { givenIn, linksIn } from './links';
import { COMMENT_LINE, SHORT_LINE } from './ping';

/** How much of what was being said goes with a mention: «guarda esto» points at something said a moment ago. */
const BEFORE_MESSAGES = 12;
const BEFORE_MS = 24 * 3_600_000;
const BEFORE_CHARS = 600;
/** The files that go when the mention brings none itself: the latest ones sent before it. */
const BEFORE_FILES = 4;
const ASKED_CHARS = 8000;

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Whether a message was passed on from General or an episode's comments (pass_to_agent, pass_comment_to_agent): its answer has a short version there. */
export const passedFromGeneral = (m: ChatMessage): boolean => m.parts.some(isSaidBeforePart);

/** What the agent is told of the short version of its answer to messages passed on to it; null when none was. */
export function shortLineFor(messages: ChatMessage[]): string | null {
  const passed = messages.filter(passedFromGeneral);
  if (!passed.length) return null;
  return passed.at(-1)!.parts.some((p) => isSaidBeforePart(p) && p.where === 'episode') ? COMMENT_LINE : SHORT_LINE;
}

/**
 * What an agent mentioned in General is passed, as the parts of the asker's message in its chat: what was being said,
 * their words (a voice note's transcript) and the files. The files are the ones they sent or quoted; with none of
 * those, the latest sent in the messages that go with it.
 * `messages` are General's latest, oldest first; the mention is those from `from` to `upTo`.
 */
export function passedParts(messages: ChatMessage[], run: { from: number; upTo: number }, title: string): MessagePart[] {
  const said = messages.slice(run.from, run.upTo + 1).filter((m) => m.authorKind === 'person' && !m.deletedAt);
  const asked = messages[run.upTo]!;
  const since = Date.parse(asked.createdAt) - BEFORE_MS;
  const before = messages
    .slice(0, run.from)
    .filter((m) => !m.deletedAt && m.state !== 'working' && Date.parse(m.createdAt) >= since)
    .slice(-BEFORE_MESSAGES);
  const quotes = said.flatMap((m) => m.parts.filter(isQuotePart));
  const quoted = quotes.flatMap((q) => messages.filter((m) => m.id === q.messageId && !m.deletedAt));

  const lines = before.flatMap((m) => {
    const body = bodyOf(m);
    return body ? [`${personOf(m)}: ${clip(body, BEFORE_CHARS)}`] : [];
  });
  const replying = quotes.map((q) => `[En respuesta a ${q.authorName}: ${quotedLine(q)}]`);
  const links = linksIn([...before, ...quoted].flatMap(givenIn));
  const context: SaidBeforePart = { type: 'said_before', from: title, text: [...lines, ...replying].join('\n'), ...(links.length ? { links } : {}) };
  const forward: ForwardPart = {
    type: 'forward',
    messageId: asked.id,
    authorName: asked.authorName,
    kind: said.some((m) => m.parts.some(isVoicePart)) ? 'voice' : 'text',
    text: clip(said.map((m) => messageText(m.parts).trim()).filter(Boolean).join('\n\n'), ASKED_CHARS),
    from: title,
    at: asked.createdAt,
  };

  const filesOf = (list: ChatMessage[]) => list.filter((m) => m.authorKind === 'person').flatMap((m) => m.parts.filter(isDocumentPart)) as DocumentPart[];
  const own = filesOf([...quoted, ...said]);
  const files = own.length ? own : filesOf(before).slice(-BEFORE_FILES);
  const once = [...new Map(files.map((f) => [f.path, f])).values()];
  return [context, forward, ...once];
}
