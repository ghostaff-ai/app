import type {
  RealtimeChannel,
  RealtimeChannelOptions,
  RealtimePostgresChangesFilter,
  RealtimePostgresChangesPayload,
  SupabaseClient,
} from '@supabase/supabase-js';

/**
 * What went wrong with a live subscription: `error` and `timeout` are retried by
 * supabase-js itself (phoenix's Channel rejoins on its own and reports
 * SUBSCRIBED again); `closed` is a channel the server ended (an expired token,
 * bindings that no longer match), which nothing reopens, so keepSubscribed
 * opens a new one.
 */
export type RealtimeTrouble = 'error' | 'timeout' | 'closed';

/** How long before opening a new channel after the server closed one, by attempt; the last repeats. */
const RESUBSCRIBE_DELAYS_MS = [1_000, 5_000, 30_000];

/** What a subscription hears on its channel. */
export type RealtimeListener =
  | { type: 'postgres_changes'; filter: { event: '*' | 'INSERT' | 'UPDATE' | 'DELETE'; schema: string; table: string; filter?: string }; on: (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => void }
  | { type: 'broadcast'; event: string; on: (message: { payload: unknown }) => void };

interface Subscription {
  listeners: RealtimeListener[];
  opts: { params?: RealtimeChannelOptions; onLive?: () => void; onTrouble?: (kind: RealtimeTrouble) => void };
}

/** One topic's channel and everyone on it. */
interface Shared {
  subscriptions: Set<Subscription>;
  live: boolean;
  current: () => RealtimeChannel;
  close: () => void;
}

const sharedOf = new WeakMap<SupabaseClient, Map<string, Shared>>();

/** Opens a topic's channel, listening for what `first` does, and keeps it open until `close()`. */
function openShared(client: SupabaseClient, topic: string, first: Subscription): Shared {
  let closed = false;
  let attempt = 0;
  let reopen: ReturnType<typeof setTimeout> | undefined;
  let channel: RealtimeChannel;
  const shared: Shared = {
    subscriptions: new Set([first]),
    live: false,
    current: () => channel,
    close: () => {
      closed = true;
      clearTimeout(reopen);
      void client.removeChannel(channel);
    },
  };
  // One may stop another as it hears: go over those there were, and skip who has left.
  const each = (tell: (s: Subscription) => void) => {
    for (const s of [...shared.subscriptions]) if (shared.subscriptions.has(s)) tell(s);
  };
  const open = () => {
    reopen = undefined;
    const mine = client.channel(topic, first.opts.params);
    channel = mine;
    first.listeners.forEach((listener, i) => {
      const hear = (payload: unknown) => each((s) => (s.listeners[i]!.on as (p: unknown) => void)(payload));
      if (listener.type === 'broadcast') mine.on('broadcast', { event: listener.event }, hear);
      else mine.on('postgres_changes', listener.filter as RealtimePostgresChangesFilter<'*'>, hear);
    });
    mine.on('system', {}, (p: { extension?: string; status?: string }) => {
      if (!closed && mine === channel && p.extension === 'postgres_changes' && p.status === 'ok') each((s) => s.opts.onLive?.());
    });
    mine.subscribe((status, err) => {
      if (closed || mine !== channel) return;
      shared.live = status === 'SUBSCRIBED';
      if (shared.live) {
        attempt = 0;
        each((s) => s.opts.onLive?.());
        return;
      }
      const kind: RealtimeTrouble = status === 'TIMED_OUT' ? 'timeout' : status === 'CLOSED' ? 'closed' : 'error';
      console.warn(`[realtime] ${topic}: ${status}`, err ?? '');
      each((s) => s.opts.onTrouble?.(kind));
      if (kind === 'closed' && !reopen) {
        reopen = setTimeout(open, RESUBSCRIBE_DELAYS_MS[Math.min(attempt++, RESUBSCRIBE_DELAYS_MS.length - 1)]);
      }
    });
  };
  open();
  return shared;
}

/**
 * A Realtime channel that stays subscribed until `stop()`. `onLive` runs on
 * every SUBSCRIBED (the first, and each one after a rejoin or a reopen), when
 * whatever happened meanwhile was missed, and once more when the server says
 * the database feeds the channel: SUBSCRIBED only says it was joined, and a
 * change made between the two is never sent. `onTrouble` hears each problem,
 * which is also logged.
 *
 * Everyone on the same topic shares one channel, which closes with the last of
 * them: supabase-js keeps one per topic, and throws at whoever adds listeners to
 * it once subscribed. The same chat is on two screens at once whenever it is
 * opened again over itself. So a topic always goes with the same listeners and
 * params, in the same order: only what each one does with what it hears differs.
 */
export function keepSubscribed(
  client: SupabaseClient,
  topic: string,
  listeners: RealtimeListener[],
  opts: Subscription['opts'],
): { current: () => RealtimeChannel; stop: () => void } {
  const topics = sharedOf.get(client) ?? new Map<string, Shared>();
  sharedOf.set(client, topics);
  const me: Subscription = { listeners, opts };
  const there = topics.get(topic);
  const shared = there ?? openShared(client, topic, me);
  if (there) {
    there.subscriptions.add(me);
    // It missed the SUBSCRIBED: told once it has this function's answer, as with a new channel.
    if (there.live) void Promise.resolve().then(() => there.live && there.subscriptions.has(me) && opts.onLive?.());
  } else topics.set(topic, shared);
  return {
    current: shared.current,
    stop: () => {
      if (!shared.subscriptions.delete(me) || shared.subscriptions.size) return;
      topics.delete(topic);
      shared.close();
    },
  };
}
