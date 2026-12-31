// The phone's side of a browser hand-off (docs/plans/ready/browser-live-view.md): read, join and end the row, and
// the private Realtime channel `handoff:<id>` the runner streams the tab over. The wire protocol is in ../handoffs.

import { type Db, rowAs } from '../db';
import {
  type ControlMessage,
  type EndMessage,
  type FocusMessage,
  type FrameMessage,
  type HandoffStatus,
  type HelloMessage,
  type InputMessage,
  type LinkMessage,
  type SeenMessage,
  handoffTopic,
} from '../handoffs';
import { keepSubscribed, type RealtimeTrouble } from './realtime';

export interface Handoff {
  id: string;
  agentId: string;
  motivo: string;
  status: HandoffStatus;
  openBy: string;
  controlUntil: string | null;
  reason: string | null;
}

interface HandoffRow {
  id: string;
  agent_id: string;
  motivo: string;
  status: HandoffStatus;
  open_by: string;
  control_until: string | null;
  reason: string | null;
}

const COLUMNS = 'id, agent_id, motivo, status, open_by, control_until, reason';

function handoffFromRow(r: HandoffRow): Handoff {
  return { id: r.id, agentId: r.agent_id, motivo: r.motivo, status: r.status, openBy: r.open_by, controlUntil: r.control_until, reason: r.reason };
}

/** A hand-off by its id, through its own policy (only the person asked sees it): null when it isn't theirs or isn't there. */
export async function readHandoff(client: Db, id: string): Promise<Handoff | null> {
  const { data, error } = await client.from('browser_handoffs').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? handoffFromRow(rowAs<HandoffRow>()(data)) : null;
}

/** The person takes the tab: `waiting` becomes `live` (15 minutes of control); refused when it isn't theirs or is over. */
export async function joinHandoff(client: Db, id: string): Promise<Handoff> {
  const { data, error } = await client.rpc('join_browser_handoff', { target: id }).single();
  if (error) throw error;
  return handoffFromRow(rowAs<HandoffRow>()(data));
}

/** The person hands it back: «Listo» (`done`) or «No puedo» (`done: false`, with an optional reason). */
export async function endHandoff(client: Db, id: string, o: { done: boolean; reason?: string }): Promise<Handoff> {
  const { data, error } = await client.rpc('end_browser_handoff', { target: id, done: o.done, why: o.reason ?? null }).single();
  if (error) throw error;
  return handoffFromRow(rowAs<HandoffRow>()(data));
}

/** How often `hello` is repeated while no frame has arrived since joining: a broadcast may be lost, or come before the runner listens. */
const HELLO_RETRY_MS = 2000;

/**
 * The phone's end of the relay. `hello` tells the runner the phone's screen and is sent on every SUBSCRIBED (a rejoin
 * after the network drops needs a full frame at once) and when the screen changes, then every 2 s until a frame arrives, since
 * one sent before the runner listens, or dropped on the way, is lost. Nothing of a frame or an input is logged. `leave`
 * closes the channel.
 */
export function openHandoffRelay(
  client: Db,
  id: string,
  on: {
    frame: (f: FrameMessage) => void;
    focus: (f: FocusMessage) => void;
    control: (c: ControlMessage) => void;
    link: (l: LinkMessage) => void;
    trouble: (kind: RealtimeTrouble) => void;
  },
): {
  hello: (v: HelloMessage) => void;
  input: (i: InputMessage) => void;
  seen: (seq: number) => void;
  end: () => void;
  leave: () => void;
} {
  let screen: HelloMessage | undefined;
  let live = false;
  let gotFrame = false;
  let retry: ReturnType<typeof setInterval> | undefined;
  const stopRetry = () => {
    clearInterval(retry);
    retry = undefined;
  };
  const say = (event: string, payload: unknown) => void channel.current().send({ type: 'broadcast', event, payload });
  const sayHello = () => {
    if (screen) say('hello', screen);
  };
  /** Now, and every 2 s until a frame answers. */
  const announce = () => {
    gotFrame = false;
    sayHello();
    retry ??= setInterval(sayHello, HELLO_RETRY_MS);
  };
  const channel = keepSubscribed(
    client,
    handoffTopic(id),
    [
      {
        type: 'broadcast',
        event: 'frame',
        on: ({ payload }) => {
          if (!gotFrame) {
            gotFrame = true;
            stopRetry();
          }
          on.frame(payload as FrameMessage);
        },
      },
      { type: 'broadcast', event: 'focus', on: ({ payload }) => on.focus(payload as FocusMessage) },
      { type: 'broadcast', event: 'control', on: ({ payload }) => on.control(payload as ControlMessage) },
      { type: 'broadcast', event: 'link', on: ({ payload }) => on.link(payload as LinkMessage) },
    ],
    {
      params: { config: { private: true, broadcast: { self: false } } },
      onLive: () => {
        live = true;
        announce();
      },
      onTrouble: (kind) => {
        live = false;
        on.trouble(kind);
      },
    },
  );
  return {
    hello: (v) => {
      screen = v;
      if (live) announce();
    },
    input: (i) => say('input', i satisfies InputMessage),
    seen: (seq) => say('seen', { seq } satisfies SeenMessage),
    end: () => say('end', {} satisfies EndMessage),
    leave: () => {
      stopRetry();
      channel.stop();
    },
  };
}
