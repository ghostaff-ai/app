// A chat's export, read in the browser and brought into General (docs/plans/ongoing/chat-import.md). Each app's
// export has its own reader (telegram.ts) and they all end in a `ChatExport`: adding WhatsApp is another reader.

/** One person (or bot, or channel) who wrote in the chat. */
export interface ImportSender {
  id: string;
  name: string;
  /** Texts and voice notes of theirs that could come in. */
  messages: number;
  /** A bot or a channel, as far as the export lets tell: it starts left out. */
  notAPerson: boolean;
}

export type ImportItem = {
  /** `messages.import_key`: «telegram:<chat>:<message>». */
  key: string;
  /** When it was written. */
  at: string;
  senderId: string;
} & ({ kind: 'text'; text: string } | { kind: 'voice'; file: string; durationMs: number; /** «Reenviado de Molinos:», when the words aren't the sender's. */ forwarded?: string });

export interface ChatExport {
  /** The chat's name in the app it comes from. */
  name: string;
  /** What every key of this chat starts with: «telegram:<chat>:». */
  keyPrefix: string;
  senders: ImportSender[];
  /** In the order they were written. */
  items: ImportItem[];
  /** Voice notes whose audio the export doesn't hold. */
  voiceLeftOut: number;
}

export type ChatImportProblem =
  /** No export in what was chosen. */
  | 'no_export'
  /** Telegram's other format, web pages. */
  | 'html_export'
  /** The whole account's export, not one chat's. */
  | 'several_chats'
  /** An export with nothing people said. */
  | 'empty'
  /** A .zip this reader can't open. */
  | 'bad_zip';

export class ChatImportError extends Error {
  constructor(readonly problem: ChatImportProblem) {
    super(`chat import: ${problem}`);
    this.name = 'ChatImportError';
  }
}
