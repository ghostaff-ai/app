import type { RealtimeChannel, RealtimeChannelOptions, SupabaseClient } from '@supabase/supabase-js';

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

/**
 * A Realtime channel that stays subscribed until `stop()`: `build` adds the
 * listeners to each new channel; `onLive` runs on every SUBSCRIBED (the first,
 * and each one after a rejoin or a reopen), when whatever happened meanwhile
 * was missed, and once more when the server says the database feeds the
 * channel: SUBSCRIBED only says it was joined, and a change made between the
 * two is never sent. `onTrouble` hears each problem, which is also logged.
 */
export function keepSubscribed(
  client: SupabaseClient,
  topic: string,
  build: (channel: RealtimeChannel) => RealtimeChannel,
  opts: { params?: RealtimeChannelOptions; onLive?: () => void; onTrouble?: (kind: RealtimeTrouble) => void },
): { current: () => RealtimeChannel; stop: () => void } {
  let stopped = false;
  let attempt = 0;
  let reopen: ReturnType<typeof setTimeout> | undefined;
  let channel: RealtimeChannel;
  const open = () => {
    reopen = undefined;
    const mine = build(client.channel(topic, opts.params));
    channel = mine;
    mine.on('system', {}, (p: { extension?: string; status?: string }) => {
      if (!stopped && mine === channel && p.extension === 'postgres_changes' && p.status === 'ok') opts.onLive?.();
    });
    mine.subscribe((status, err) => {
      if (stopped || mine !== channel) return;
      if (status === 'SUBSCRIBED') {
        attempt = 0;
        opts.onLive?.();
        return;
      }
      const kind: RealtimeTrouble = status === 'TIMED_OUT' ? 'timeout' : status === 'CLOSED' ? 'closed' : 'error';
      console.warn(`[realtime] ${topic}: ${status}`, err ?? '');
      opts.onTrouble?.(kind);
      if (kind === 'closed' && !reopen) {
        reopen = setTimeout(open, RESUBSCRIBE_DELAYS_MS[Math.min(attempt++, RESUBSCRIBE_DELAYS_MS.length - 1)]);
      }
    });
  };
  open();
  return {
    current: () => channel,
    stop: () => {
      stopped = true;
      clearTimeout(reopen);
      void client.removeChannel(channel);
    },
  };
}
