// The wire protocol of a browser hand-off: what the runner and the phone say to each other over the private
// Realtime broadcast channel `handoff:<id>`. One broadcast event per message; the runner (apps/runner/src/relay.ts)
// and the app both import this file.

import type { MessagePart } from './chat';

/**
 * Phone → runner: the room the page has on the phone's screen, on every (re)join, so the runner sends a full frame at
 * once, and again when it changes (the keyboard opens, the phone turns).
 */
export interface HelloMessage {
  width: number;
  height: number;
  dpr: number;
}

/**
 * Phone → runner: a touch, typed text or a key, in the phone's frame coordinates. A `tap` goes whole; a finger that
 * drags or stays goes as it happens: `down`, `move`s and `up`. `press` and `wheel` are those of an app not updated yet,
 * which sent them once the finger lifted. Then, what the person picked
 * (`choose`, the options' indexes) or wrote (`fill`, as the field's own value: `2026-12-30`) for the last `control`;
 * `close`, for the window the page opened and the phone shows; or `open`, a link the person pasted (one mailed to them),
 * which the runner answers with `link`.
 */
export type InputMessage =
  | { kind: 'tap' | 'down' | 'move' | 'press'; x: number; y: number }
  | { kind: 'up' }
  | { kind: 'wheel'; x: number; y: number; dx: number; dy: number }
  | { kind: 'text'; text: string }
  | { kind: 'key'; key: 'Enter' | 'Backspace' | 'Tab' }
  | { kind: 'choose'; control: number; options: number[] }
  | { kind: 'fill'; control: number; value: string }
  | { kind: 'close' }
  | { kind: 'open'; url: string };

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
  /** It is of a window the page opened while the person drives («Entrar con Google»), which they may close. */
  popup?: true;
}

/** Runner → phone: whether the focused element takes text, and whether it is a password field. */
export interface FocusMessage {
  editable: boolean;
  password: boolean;
}

/** The date and time fields the phone shows its own control for, by their `type`. */
export const DATE_FIELDS = ['date', 'time', 'month', 'datetime-local'] as const;
export type DateField = (typeof DATE_FIELDS)[number];

export interface SelectOption {
  /** Its place in the page's list: what `choose` sends back. */
  index: number;
  label: string;
  group: string | null;
  selected: boolean;
  disabled: boolean;
}

/**
 * Runner → phone: the person tapped a `<select>` or a date field. A headless browser does not draw their lists and
 * calendars, so the phone shows its own. `label` is the field's name in the page, or empty.
 */
export type ControlMessage = { id: number; label: string } & (
  | { kind: 'select'; multiple: boolean; options: SelectOption[] }
  | { kind: 'date'; field: DateField; value: string }
);

/** Runner → phone: whether the link the person pasted is being opened; refused when it is not of a site open there. */
export interface LinkMessage {
  opened: boolean;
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
  control: ControlMessage;
  link: LinkMessage;
}

export type HandoffMessages = PhoneToRunner & RunnerToPhone;
export type HandoffEvent = keyof HandoffMessages;

export const HANDOFF_EVENTS = {
  phoneToRunner: ['hello', 'input', 'seen', 'end'],
  runnerToPhone: ['frame', 'focus', 'control', 'link'],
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

/**
 * How often the phone repeats where a finger still down is. The runner lifts one it hears nothing of for three times
 * as long: its `up` was lost, as a broadcast may be.
 */
export const FINGER_REPEAT_MS = 1_000;

/** The most characters one `text` input carries. */
export const MAX_TEXT_INPUT = 1000;

/** The longest link the person may paste: those mailed carry long tokens. */
export const MAX_LINK = 8_000;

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
