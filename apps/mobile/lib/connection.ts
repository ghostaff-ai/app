import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { engineUrl, supabaseAnonKey, supabaseUrl } from './env';

// Whether the app can reach the service, for the one line that says so (ConnectionLine.tsx). Nothing asks while all
// is well: every request the app makes already tells. One that fails, or takes long, or the live connection dropping,
// only raises a doubt; then the app looks for itself, and says so when several looks in a row fail, so a blip or a
// request that failed on its own shows nothing. It goes on looking until the service answers.
//
// In plain JavaScript on purpose: the phone's own network state (NetInfo, expo-network) is a native module, so a new
// store build, and it only knows whether there is a network, not whether the service answers through it.

/** `offline`: nothing answers. `down`: the network is fine and the service isn't. */
export type Trouble = 'offline' | 'down';

/** Failed looks in a row before saying so. */
export const LOOKS = 3;
const BETWEEN_LOOKS_MS = 2_500;
/** Once said: how often to look for it coming back. */
const BACK_LOOKS_MS = 5_000;
/** A look with no answer by then has failed. */
const LOOK_MS = 4_000;
/** A request with no answer by then raises a doubt: on a dead network a phone waits a minute before failing. */
export const SLOW_MS = 8_000;

/** Follows the connection. `look` asks the service: null when it answers. */
export function followConnection(look: () => Promise<Trouble | null>) {
  let trouble: Trouble | null = null;
  let failed = 0;
  let doubting = false;
  let away = false;
  /** It was said, and the screens haven't been read again since. */
  let missed = false;
  /** The look in progress; one that ends after this has moved on is ignored. */
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const waiting = new Set<() => void>();

  const say = (next: Trouble | null) => {
    if (next === trouble) return;
    trouble = next;
    for (const l of listeners) l();
  };
  const settle = () => {
    turn++;
    clearTimeout(timer);
    doubting = false;
    failed = 0;
  };
  const check = async () => {
    clearTimeout(timer);
    const mine = ++turn;
    const found = await look();
    if (mine !== turn) return;
    if (!found) return reached();
    failed++;
    if (failed >= LOOKS) {
      missed = true;
      say(found);
    }
    timer = setTimeout(() => void check(), trouble ? BACK_LOOKS_MS : BETWEEN_LOOKS_MS);
  };
  /** The service answered. */
  function reached(): void {
    if (away) return;
    settle();
    say(null);
    if (!missed) return;
    missed = false;
    for (const l of [...waiting]) l();
  }
  /** Something says it may not be reachable. */
  function doubt(): void {
    if (away || doubting) return;
    doubting = true;
    void check();
  }
  return {
    trouble: () => trouble,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Calls `listener` each time the service is back after having said it wasn't there. */
    onBack(listener: () => void): () => void {
      waiting.add(listener);
      return () => {
        waiting.delete(listener);
      };
    },
    reached,
    doubt,
    /** Looks now instead of at its turn: the browser says there is a network again. */
    lookNow() {
      if (doubting && !away) void check();
    },
    /** In the background requests are cut off and mean nothing. What was said is taken back, and looked at anew on returning. */
    leave() {
      away = true;
      settle();
      say(null);
    },
    comeBack() {
      if (!away) return;
      away = false;
      if (missed) doubt();
    },
  };
}

type Connection = ReturnType<typeof followConnection>;

/** `fetch`, telling `connection` how each request went. An answer clears a doubt only from the service the looks ask. */
export function watchedFetch(connection: Pick<Connection, 'doubt' | 'reached'>, clears: boolean): typeof fetch {
  return async (input, init) => {
    const slow = setTimeout(connection.doubt, SLOW_MS);
    try {
      const res = await fetch(input, init);
      if (res.status >= 500) connection.doubt();
      else if (clears) connection.reached();
      return res;
    } catch (e) {
      connection.doubt();
      throw e;
    } finally {
      clearTimeout(slow);
    }
  };
}

/** The status of `url`'s answer, or null for none in time. */
async function ask(url: string, init: RequestInit): Promise<number | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LOOK_MS);
  try {
    return (await fetch(url, { ...init, cache: 'no-store', signal: abort.signal })).status;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Asks the database's side, where everything on screen comes from, and the engine, hosted elsewhere, to tell whose fault it is. */
export async function lookAtService(): Promise<Trouble | null> {
  const [service, engine] = await Promise.all([
    ask(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: supabaseAnonKey } }),
    engineUrl ? ask(`${engineUrl.replace(/\/$/, '')}/health`, {}) : null,
  ]);
  if (service !== null) return service < 500 ? null : 'down';
  if (Platform.OS === 'web' && navigator.onLine === false) return 'offline';
  return engine !== null ? 'down' : 'offline';
}

export const connection = followConnection(lookAtService);

/** What stops the app reaching the service, or null. */
export const useTrouble = () => useSyncExternalStore(connection.subscribe, connection.trouble, connection.trouble);

/** Runs `onBack` when the service is back, for a screen to read again what it couldn't. */
export function useOnBack(onBack: () => void): void {
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => connection.onBack(() => latest.current()), []);
}

/** Listens to the app coming and going and, on the web, to the browser's own word on the network. Mounted once. */
export function useFollowConnection(): void {
  useEffect(() => {
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'background') connection.leave();
      else if (s === 'active') connection.comeBack();
    });
    if (Platform.OS !== 'web') return () => app.remove();
    window.addEventListener('offline', connection.doubt);
    window.addEventListener('online', connection.lookNow);
    return () => {
      app.remove();
      window.removeEventListener('offline', connection.doubt);
      window.removeEventListener('online', connection.lookNow);
    };
  }, []);
}
