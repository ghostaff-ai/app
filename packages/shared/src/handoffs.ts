// The wire protocol of a browser hand-off: what the runner and the phone say to each other over the private
// Realtime broadcast channel `handoff:<id>`. One broadcast event per message; the runner (apps/runner/src/relay.ts)
// and the app both import this file.

import type { MessagePart } from './chat';

/** Phone → runner: the phone's screen, once per (re)join, so the runner sends a full frame at once. */
export interface HelloMessage {
  width: number;
  height: number;
  dpr: number;
}

/** Phone → runner: a touch, a scroll, typed text or a key, in the phone's frame coordinates. */
export type InputMessage =
  | { kind: 'tap' | 'press'; x: number; y: number }
  | { kind: 'wheel'; x: number; y: number; dx: number; dy: number }
  | { kind: 'text'; text: string }
  | { kind: 'key'; key: 'Enter' | 'Backspace' | 'Tab' };

/** Phone → runner: the newest frame the phone has drawn. */
export interface SeenMessage {
  seq: number;
}

/** Phone → runner: the person is done. */
export type EndMessage = Record<string, never>;

/** Runner → phone: one JPEG of the tab; `jpeg` is base64. */
export interface FrameMessage {
  seq: number;
  jpeg: string;
  width: number;
  height: number;
}

/** Runner → phone: whether the focused element takes text, and whether it is a password field. */
export interface FocusMessage {
  editable: boolean;
  password: boolean;
}

export interface PhoneToRunner {
  hello: HelloMessage;
  input: InputMessage;
  seen: SeenMessage;
  end: EndMessage;
}

export interface RunnerToPhone {
  frame: FrameMessage;
  focus: FocusMessage;
}

export type HandoffMessages = PhoneToRunner & RunnerToPhone;
export type HandoffEvent = keyof HandoffMessages;

export const HANDOFF_EVENTS = {
  phoneToRunner: ['hello', 'input', 'seen', 'end'],
  runnerToPhone: ['frame', 'focus'],
} as const;

/**
 * A hand-off's motivo as the database keeps it (open_browser_handoff): without the agent's level tags, `<nivel>` and
 * `<aviso>` with their closings in any case, taken out until none is left (`<niv<nivel>el>` leaves none), and trimmed.
 * Its 1 to 200 characters are counted on this.
 */
export function motivoWithoutTags(motivo: string): string {
  let out = motivo;
  while (/<\/?(nivel|aviso)>/i.test(out)) out = out.replace(/<\/?(nivel|aviso)>/gi, '');
  return out.trim();
}

/** The most characters one `text` input carries. */
export const MAX_TEXT_INPUT = 1000;

/**
 * Frames the runner has sent that the phone has not acknowledged with `seen`: past this, newer ones are dropped. One
 * unacknowledged for 3 seconds stops counting (apps/runner/src/streamer.ts): a broadcast, or its `seen`, may be lost.
 */
export const MAX_UNSEEN = 2;

/** The Realtime channel of one hand-off. */
export function handoffTopic(id: string): string {
  return `handoff:${id}`;
}

/** What a hand-off's row says: `waiting` to be opened, `live` while the person drives, then how it ended. */
export type HandoffStatus = 'waiting' | 'live' | 'done' | 'cancelled' | 'expired';

/**
 * The card an agent's `necesito_persona` posts in its chat, kept in step with the row by the database
 * (`browser_handoff_parts`, supabase/migrations/20261220100001_browser_handoffs.sql): who is asked, why, and how it stands.
 */
export interface BrowserPart {
  type: 'navegador';
  handoffId: string;
  /** Why the agent needs a person, in Spanish. */
  motivo: string;
  /** The person asked: the card's button is theirs alone. */
  personId: string;
  personName: string | null;
  status: HandoffStatus;
  /** The instant after which it can no longer be opened. */
  openBy: string;
  /** The end of the person's control so far; null until they join. */
  controlUntil: string | null;
}

export function isBrowserPart(p: MessagePart): p is BrowserPart & MessagePart {
  return p.type === 'navegador' && typeof (p as { handoffId?: unknown }).handoffId === 'string';
}
