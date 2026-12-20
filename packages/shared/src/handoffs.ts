// The wire protocol of a browser hand-off: what the runner and the phone say to each other over the private
// Realtime broadcast channel `handoff:<id>`. One broadcast event per message; the runner (apps/runner/src/relay.ts)
// and the app both import this file.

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

/** The most characters one `text` input carries. */
export const MAX_TEXT_INPUT = 1000;

/** Frames the runner has sent that the phone has not acknowledged with `seen`: past this, older ones are dropped. */
export const MAX_UNSEEN = 2;

/** The Realtime channel of one hand-off. */
export function handoffTopic(id: string): string {
  return `handoff:${id}`;
}
