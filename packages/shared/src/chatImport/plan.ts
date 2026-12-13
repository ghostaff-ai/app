// Who is who in an imported chat, what is left to bring, and what transcribing it costs.

import type { ChatExport, ImportItem, ImportSender } from './types';

/** The app an imported message was written in, as its bubble says it; null for one written here. */
export function importedFrom(importKey: string | null | undefined): string | null {
  return importKey?.startsWith('telegram:') ? 'Telegram' : null;
}

/** Whose messages they become: a member's (their user id), the sender's own under their name, or nobody's. */
export type SenderChoice = { as: 'member'; userId: string } | { as: 'name' } | { as: 'nobody' };

/** A message already in General from this chat (the database's `imported_messages`). */
export interface ImportedMessage {
  key: string;
  authorUserId: string | null;
  /** A voice note's; null for a text or a message since deleted. */
  transcription: 'pending' | 'done' | 'failed' | 'empty' | null;
}

const words = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How alike two names are, 0 to 1: the same, the same first name, or one inside the other («Álvaro» in «Álvaro Gil»). */
export function nameLikeness(a: string, b: string): number {
  const [x, y] = [words(a), words(b)];
  if (!x.length || !y.length) return 0;
  if (x.join(' ') === y.join(' ')) return 1;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.every((w) => long.includes(w))) return 0.9;
  // The same first name with another surname may be another person.
  if (x[0] === y[0]) return x.length === 1 || y.length === 1 ? 0.8 : 0.3;
  return 0;
}

const ALIKE = 0.8;

/**
 * Each sender's starting choice: what an earlier import of this chat did; else the one member whose name is alike;
 * else their own name, or nobody for a bot.
 */
export function startingChoices(
  chat: ChatExport,
  members: ReadonlyArray<{ userId: string; displayName: string }>,
  imported: readonly ImportedMessage[] = [],
): Record<string, SenderChoice> {
  const before = new Map(imported.map((m) => [m.key, m]));
  const choices: Record<string, SenderChoice> = {};
  for (const item of chat.items) {
    const was = before.get(item.key);
    if (!was || choices[item.senderId]) continue;
    choices[item.senderId] = was.authorUserId && members.some((m) => m.userId === was.authorUserId) ? { as: 'member', userId: was.authorUserId } : { as: 'name' };
  }
  const guess = (s: ImportSender): SenderChoice => {
    if (s.notAPerson) return { as: 'nobody' };
    const alike = members.map((m) => ({ m, n: nameLikeness(s.name, m.displayName) })).filter((x) => x.n >= ALIKE).sort((a, b) => b.n - a.n);
    const best = alike[0];
    return best && best.n > (alike[1]?.n ?? 0) ? { as: 'member', userId: best.m.userId } : { as: 'name' };
  };
  for (const s of chat.senders) choices[s.id] ??= guess(s);
  return choices;
}

/** A message as `import_chat_messages` and the engine take it. */
export interface OutgoingItem {
  key: string;
  at: string;
  author: string | null;
  name: string;
}

export interface ImportPlan {
  /** To write, or to sign as someone else. */
  texts: Array<OutgoingItem & { text: string }>;
  /** To bring, or to transcribe again. */
  voices: Array<OutgoingItem & { file: string; durationMs: number; forwarded?: string }>;
}

/** What is left to bring, given who is who and what is already in. */
export function importPlan(chat: ChatExport, choices: Record<string, SenderChoice>, imported: readonly ImportedMessage[]): ImportPlan {
  const names = new Map(chat.senders.map((s) => [s.id, s.name]));
  const before = new Map(imported.map((m) => [m.key, m]));
  const plan: ImportPlan = { texts: [], voices: [] };
  for (const item of chat.items) {
    const choice = choices[item.senderId] ?? { as: 'nobody' };
    if (choice.as === 'nobody') continue;
    const author = choice.as === 'member' ? choice.userId : null;
    const out: OutgoingItem = { key: item.key, at: item.at, author, name: names.get(item.senderId) ?? 'Telegram' };
    const was = before.get(item.key);
    if (item.kind === 'voice' && (!was || was.transcription === 'pending' || was.transcription === 'failed')) {
      plan.voices.push({ ...out, file: item.file, durationMs: item.durationMs, ...(item.forwarded ? { forwarded: item.forwarded } : {}) });
    } else if (item.kind === 'text' && !was) {
      plan.texts.push({ ...out, text: item.text });
    }
    // Already in and signed by someone else: sent again, the database keeps its words and changes who signs.
    if (was && was.authorUserId !== author) plan.texts.push({ ...out, text: item.kind === 'text' ? item.text : 'Nota de voz' });
  }
  return plan;
}

export const spokenMs = (voices: ReadonlyArray<{ durationMs: number }>): number => voices.reduce((sum, v) => sum + v.durationMs, 0);

/** Gemini 3.5 Transcribe's list price (docs/plans/ongoing/voice.md, 2026-11-19), the model the engine's transcribe.ts uses. */
export const TRANSCRIBE_USD_PER_MINUTE = 0.005;

/** «unos 1,56 $»: what transcribing that long costs, an estimate from the list price. */
export function transcriptionCost(ms: number): string {
  const usd = (ms / 60_000) * TRANSCRIBE_USD_PER_MINUTE;
  return usd < 0.01 ? 'menos de 0,01 $' : `unos ${usd.toFixed(2).replace('.', ',')} $`;
}

/** «5 h 12 min», «12 min». */
export function spokenLength(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'menos de 1 min';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}
