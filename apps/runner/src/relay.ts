import { RealtimeClient } from '@supabase/realtime-js';
import { HANDOFF_EVENTS, type PhoneToRunner, type RunnerToPhone } from '@ghostaff/shared';

/** A message bigger than this is dropped before any handler: the phone never sends more than a line of text. */
export const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;

export type RelayTrouble = 'error' | 'timeout' | 'closed';

/**
 * The runner's end of a hand-off's channel. It is the seam a different transport (the Redis fallback of the plan's
 * Task 1) would replace: the streamer and the tool only see this.
 */
export interface RelayLink {
  /** Resolves once the message was delivered to the channel; rejects when it was not ('timed out' or 'error'), so a caller never counts a message that never left. */
  send<E extends keyof RunnerToPhone>(event: E, payload: RunnerToPhone[E]): Promise<void>;
  on<E extends keyof PhoneToRunner>(event: E, cb: (payload: PhoneToRunner[E]) => void): void;
  close(): Promise<void>;
}

export interface RelayChannel {
  on(type: 'broadcast', filter: { event: string }, cb: (message: { payload: unknown }) => void): RelayChannel;
  subscribe(cb: (status: string, err?: Error) => void): RelayChannel;
  send(message: { type: 'broadcast'; event: string; payload: unknown }): Promise<'ok' | 'timed out' | 'error'>;
  unsubscribe(): Promise<string>;
}

/** The part of realtime-js's RealtimeClient used here, so a test can stand in for it. */
export interface RelayClient {
  channel(topic: string, opts: { config: { private: boolean; broadcast: { self: boolean } } }): RelayChannel;
  /** Asks the `accessToken` callback for the token and puts it in the payload of the joins that follow. */
  setAuth(): Promise<void>;
  disconnect(): void;
}

export type CreateRelayClient = (url: string, opts: { params: { apikey: string }; accessToken: () => Promise<string | null> }) => RelayClient;

const createRealtimeClient: CreateRelayClient = (url, opts) => new RealtimeClient(url, opts) as unknown as RelayClient;

/**
 * Joins `relay.topic` as a private broadcast channel with `relay.token` (a custom-role JWT) as its access token, and
 * resolves once subscribed. realtime-js rejoins on its own after a drop and reports each problem to `onTrouble`; the
 * peer says `hello` again on its side, so nothing is replayed here. Only the phone's events are listened to, and a
 * payload over MAX_PAYLOAD_BYTES is dropped before a handler sees it.
 */
export async function joinRelay(
  relay: { url: string; apikey: string; token: string; topic: string },
  onTrouble: (kind: RelayTrouble) => void,
  createClient: CreateRelayClient = createRealtimeClient,
): Promise<RelayLink> {
  const client = createClient(`${relay.url.replace(/\/$/, '')}/realtime/v1`, { params: { apikey: relay.apikey }, accessToken: async () => relay.token });
  // Before subscribing: realtime-js fixes the first join's payload at `subscribe()`, and asks for the token only after.
  // Without this the join goes out as the apikey's `anon`, which a private channel refuses.
  await client.setAuth();
  const channel = client.channel(relay.topic, { config: { private: true, broadcast: { self: false } } });
  const handlers = new Map<string, Array<(payload: never) => void>>();

  for (const event of HANDOFF_EVENTS.phoneToRunner) {
    channel.on('broadcast', { event }, ({ payload }) => {
      if (JSON.stringify(payload ?? null).length > MAX_PAYLOAD_BYTES) return;
      for (const cb of handlers.get(event) ?? []) cb(payload as never);
    });
  }

  let closing = false;
  await new Promise<void>((resolve, reject) => {
    let joined = false;
    channel.subscribe((status, err) => {
      if (closing) return;
      if (status === 'SUBSCRIBED') {
        joined = true;
        resolve();
        return;
      }
      const kind: RelayTrouble = status === 'TIMED_OUT' ? 'timeout' : status === 'CLOSED' ? 'closed' : 'error';
      if (joined) onTrouble(kind);
      else {
        client.disconnect();
        reject(new Error(`could not join the relay channel: ${status}${err ? ` (${err.message})` : ''}`));
      }
    });
  });

  return {
    async send(event, payload) {
      const result = await channel.send({ type: 'broadcast', event, payload });
      if (result !== 'ok') throw new Error(`relay send of ${event} failed: ${result}`);
    },
    on(event, cb) {
      handlers.set(event, [...(handlers.get(event) ?? []), cb as (payload: never) => void]);
    },
    async close() {
      closing = true;
      await channel.unsubscribe();
      client.disconnect();
    },
  };
}
