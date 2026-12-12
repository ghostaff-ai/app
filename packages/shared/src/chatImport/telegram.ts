// Telegram Desktop's «Machine-readable JSON» export of one chat: `result.json`, with the voice notes beside it in
// `voice_messages/`. Service messages are left out; a photo, a video, a sticker or a file is a line of text.

import { type ChatExport, ChatImportError, type ImportItem, type ImportSender } from './types';

/** post_message's limit; Telegram's own is 4096, but a link's address is written out. */
const MAX_TEXT = 8000;

interface TelegramMessage {
  id?: number;
  type?: string;
  date?: string;
  date_unixtime?: string;
  from?: string | null;
  from_id?: string | number;
  text?: unknown;
  forwarded_from?: string | null;
  via_bot?: string;
  inline_bot_buttons?: unknown;
  media_type?: string;
  file?: string;
  file_name?: string;
  photo?: string;
  duration_seconds?: number;
  sticker_emoji?: string;
  performer?: string;
  title?: string;
  poll?: { question?: unknown };
  contact_information?: { first_name?: string; last_name?: string };
  location_information?: unknown;
}

/** The text, a string or a list of plain strings and formatted pieces; a link with other words keeps its address. */
function plainText(text: unknown): string {
  if (typeof text === 'string') return text;
  if (!Array.isArray(text)) return '';
  return text
    .map((piece: unknown) => {
      if (typeof piece === 'string') return piece;
      const p = piece as { text?: unknown; type?: unknown; href?: unknown } | null;
      const words = typeof p?.text === 'string' ? p.text : '';
      return p?.type === 'text_link' && typeof p.href === 'string' && p.href !== words ? `${words} (${p.href})` : words;
    })
    .join('');
}

/** «(File not included. Change data exporting settings to download.)»: in the export by name only. */
const isThere = (path: string | undefined): path is string => !!path && !path.startsWith('(');

/** What the database can keep: no NUL, and no half of an emoji, which a cut leaves. */
const clean = (s: string, max = MAX_TEXT) => s.replace(/\0/g, '').slice(0, max).replace(/\p{Cs}/gu, '').trim();

/** What stands for what isn't text: «Foto», a file's name; null for a message of words alone. */
function mediaLine(m: TelegramMessage): string | null {
  switch (m.media_type) {
    case 'sticker':
      return m.sticker_emoji ? `Sticker ${m.sticker_emoji}` : 'Sticker';
    case 'animation':
      return 'GIF';
    case 'video_message':
    case 'video_file':
      return 'Vídeo';
  }
  if (m.photo) return 'Foto';
  if (m.file || m.file_name) {
    const song = [m.performer, m.title].filter(Boolean).join(' - ');
    return m.file_name || (isThere(m.file) ? m.file.split('/').pop()! : '') || song || 'Archivo';
  }
  if (m.poll) return `Encuesta: ${plainText(m.poll.question)}`;
  if (m.contact_information) return `Contacto: ${[m.contact_information.first_name, m.contact_information.last_name].filter(Boolean).join(' ')}`;
  if (m.location_information) return 'Ubicación';
  return null;
}

/** «telegram:channel123:»: a chat's number is only unique within its kind. A group's kind doesn't say if it is public: that changes. */
function keyPrefix(type: unknown, id: number): string {
  const t = typeof type === 'string' ? type : '';
  const kind = /channel|supergroup/.test(t) ? 'channel' : t.includes('group') ? 'group' : 'user';
  return `telegram:${kind}${id}:`;
}

/** A bot's username always ends in «bot», and its name often does; «Abbot» is a person. */
const namedLikeABot = (name: string) => /(^|[\s_-])bot$/i.test(name.trim()) || /[a-z0-9]Bot$/.test(name.trim());

/** Reads `result.json`, already parsed; `has` says whether the export holds a file. */
export function readTelegramExport(json: unknown, has: (path: string) => boolean): ChatExport {
  const chat = json as { name?: unknown; type?: unknown; id?: unknown; messages?: unknown; chats?: unknown } | null;
  if (chat && typeof chat === 'object' && chat.chats) throw new ChatImportError('several_chats');
  if (!chat || typeof chat !== 'object' || !Array.isArray(chat.messages) || typeof chat.id !== 'number') throw new ChatImportError('no_export');

  const prefix = keyPrefix(chat.type, chat.id);
  const senders = new Map<string, ImportSender>();
  const items: ImportItem[] = [];
  let voiceLeftOut = 0;
  let second = -1;
  let inSecond = 0;

  for (const m of chat.messages as TelegramMessage[]) {
    if (m?.type !== 'message' || typeof m.id !== 'number') continue;
    const at = m.date_unixtime ? Number(m.date_unixtime) : Math.floor(Date.parse(m.date ?? '') / 1000);
    if (!Number.isFinite(at)) continue;
    // Telegram's dates have no milliseconds: those of one second keep their order.
    inSecond = at === second ? inSecond + 1 : 0;
    second = at;
    const instant = () => new Date(at * 1000 + Math.min(inSecond, 999)).toISOString();

    const senderId = String(m.from_id ?? 'unknown');
    const sender = senders.get(senderId) ?? { id: senderId, name: 'Cuenta eliminada', messages: 0, notAPerson: senderId.startsWith('channel') };
    const name = clean(m.from ?? '');
    if (name) sender.name = name; // the latest they went by
    if (m.inline_bot_buttons && !m.via_bot) sender.notAPerson = true;
    senders.set(senderId, sender);

    const base = { key: `${prefix}${m.id}`, at: instant(), senderId };
    const said = clean(plainText(m.text));
    // Null when the account it came from is gone.
    const forwarded = m.forwarded_from === undefined ? null : `Reenviado de ${clean(m.forwarded_from ?? '', 80) || 'una cuenta eliminada'}:`;
    if (m.media_type === 'voice_message') {
      if (isThere(m.file) && has(m.file)) {
        items.push({ ...base, kind: 'voice', file: m.file, durationMs: Math.max(0, Math.round((m.duration_seconds ?? 0) * 1000)), ...(forwarded ? { forwarded } : {}) });
        sender.messages += 1;
      } else voiceLeftOut += 1;
      // The words written under a voice note are a message of their own.
      if (said) {
        inSecond += 1;
        items.push({ ...base, key: `${base.key}_text`, at: instant(), kind: 'text', text: clean([forwarded, said].filter(Boolean).join('\n')) });
      }
      continue;
    }
    const body = [mediaLine(m), said].filter(Boolean).join('\n');
    if (!body) continue;
    items.push({ ...base, kind: 'text', text: clean([forwarded, body].filter(Boolean).join('\n')) });
    sender.messages += 1;
  }

  for (const s of senders.values()) if (namedLikeABot(s.name) || chat.type === 'bot_chat' && s.id === `user${chat.id}`) s.notAPerson = true;
  if (items.length === 0 && voiceLeftOut === 0) throw new ChatImportError('empty');
  return {
    name: typeof chat.name === 'string' && chat.name ? chat.name : 'Telegram',
    keyPrefix: prefix,
    senders: [...senders.values()].filter((s) => s.messages > 0).sort((a, b) => b.messages - a.messages),
    items,
    voiceLeftOut,
  };
}
