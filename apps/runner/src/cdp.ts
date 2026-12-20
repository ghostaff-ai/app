// A Chrome DevTools Protocol client over Node's global WebSocket, attached to the browser (not one tab): a tab is
// reached through a flat session (`Target.attachToTarget({ flatten: true })`) and its `sessionId`. It sits beside
// Playwright's own connection to the same port; closing it closes only this connection, never Chromium.
// Nothing here logs: a message can carry a frame of the tab or a keystroke of the person.

/** An open tab, as Chromium's DevTools HTTP endpoint lists it. */
export interface PageTarget {
  id: string;
  url: string;
  title: string;
}

export type CdpListener = (params: any, sessionId?: string) => void;

export interface Cdp {
  /** Resolves with the method's result; rejects with `<method>: <Chromium's message>`, never with the params. */
  send<T = any>(method: string, params?: object, sessionId?: string): Promise<T>;
  /** Listens to an event of any session (the listener gets its `sessionId`); returns the way to stop listening. */
  on(event: string, cb: CdpListener): () => void;
  /** The open tabs, the most recently created or brought to the front first (Chromium sorts `/json/list` so; `Target.getTargets` has no order). */
  pages(): Promise<PageTarget[]>;
  close(): Promise<void>;
}

/** Connects to the browser behind `httpUrl` (`http://127.0.0.1:<port>`, from `launchChromium`). */
export async function connectCdp(httpUrl: string): Promise<Cdp> {
  const base = httpUrl.replace(/\/$/, '');
  const { webSocketDebuggerUrl } = await getJson<{ webSocketDebuggerUrl: string }>(`${base}/json/version`);
  const socket = new WebSocket(webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve(), { once: true });
    socket.addEventListener('error', () => reject(new Error('could not open the DevTools connection')), { once: true });
  });

  let nextId = 0;
  let closed = false;
  const pending = new Map<number, { method: string; resolve: (result: any) => void; reject: (e: Error) => void }>();
  const listeners = new Map<string, Set<CdpListener>>();

  socket.addEventListener('message', (message) => {
    const data = JSON.parse(String(message.data)) as {
      id?: number;
      result?: unknown;
      error?: { message: string };
      method?: string;
      params?: unknown;
      sessionId?: string;
    };
    if (data.id !== undefined) {
      const call = pending.get(data.id);
      if (!call) return;
      pending.delete(data.id);
      if (data.error) call.reject(new Error(`${call.method}: ${data.error.message}`));
      else call.resolve(data.result);
      return;
    }
    if (data.method) for (const cb of [...(listeners.get(data.method) ?? [])]) cb(data.params, data.sessionId);
  });
  socket.addEventListener('close', () => {
    closed = true;
    for (const call of pending.values()) call.reject(new Error(`${call.method}: the DevTools connection closed`));
    pending.clear();
  });

  return {
    send(method, params = {}, sessionId) {
      if (closed) return Promise.reject(new Error(`${method}: the DevTools connection is closed`));
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, { method, resolve, reject });
        socket.send(JSON.stringify(sessionId === undefined ? { id, method, params } : { id, method, params, sessionId }));
      });
    },
    on(event, cb) {
      const set = listeners.get(event) ?? new Set<CdpListener>();
      set.add(cb);
      listeners.set(event, set);
      return () => set.delete(cb);
    },
    async pages() {
      const targets = await getJson<Array<{ id: string; type: string; url: string; title: string }>>(`${base}/json/list`);
      return targets.filter((t) => t.type === 'page').map(({ id, url, title }) => ({ id, url, title }));
    },
    async close() {
      if (closed) return;
      const gone = new Promise((resolve) => socket.addEventListener('close', resolve, { once: true }));
      socket.close();
      await gone;
    },
  };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`DevTools endpoint ${new URL(url).pathname} answered ${res.status}`);
  return (await res.json()) as T;
}
