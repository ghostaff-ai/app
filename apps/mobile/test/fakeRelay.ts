// test/fakeRelay.ts
//
// Test-only: a Supabase client whose one Realtime channel the test drives, for a screen that talks over a
// broadcast relay (the browser hand-off, navegador/[handoff].tsx). `status` is what the server reports to the
// subscription, `hear` a broadcast from the other end, `sent` what the app said on it.

type Listener = (message: { payload: unknown }) => void;

export function fakeRelayClient() {
  const relay = {
    opened: [] as string[],
    removed: 0,
    sent: [] as Array<{ event: string; payload: unknown }>,
    report: null as null | ((status: string) => void),
    handlers: new Map<string, Listener>(),
    status: (status: string) => relay.report?.(status),
    hear: (event: string, payload: unknown) => relay.handlers.get(event)?.({ payload }),
    said: (event: string) => relay.sent.filter((m) => m.event === event).map((m) => m.payload),
    reset: () => {
      relay.opened = [];
      relay.removed = 0;
      relay.sent = [];
      relay.report = null;
      relay.handlers = new Map();
    },
  };
  const supabase = {
    channel: (topic: string) => {
      relay.opened.push(topic);
      const ch = {
        on: (_type: string, filter: { event?: string }, f: Listener) => {
          if (filter.event) relay.handlers.set(filter.event, f);
          return ch;
        },
        subscribe: (cb: (status: string) => void) => {
          relay.report = cb;
          return ch;
        },
        send: async (m: { event: string; payload: unknown }) => {
          relay.sent.push({ event: m.event, payload: m.payload });
          return 'ok';
        },
      };
      return ch;
    },
    removeChannel: async () => {
      relay.removed++;
      return 'ok';
    },
  };
  return { supabase, relay };
}
