import AsyncStorage from '@react-native-async-storage/async-storage';
import { describeError } from '@ghostaff/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { connection } from './connection';

// What the app last read, kept so a screen shows it at once and refreshes underneath (app-speed.md, step 2):
// in memory for this session, and on the phone (the browser's storage on the web) for the next launch. One
// person's at a time: keys carry who is signed in (setCacheOwner), and signing out wipes it all (clearCache).
// Only reads are kept; every write still goes to the database, and the next read replaces what is here. A read that
// says the same as what is kept replaces nothing: the same object stays, so no screen redraws for it.

const PREFIX = 'ghostaff.cache.';
const INDEX = `${PREFIX}index`;
/**
 * At most this many entries stay on the phone, the least recently read from the database dropped first: about 2 MB (a
 * chat takes four, some 50 KB). Android's storage stops at 6 MB, and on the web the session lives in the same one.
 */
export const MAX_STORED = 120;

const memory = new Map<string, unknown>();
/** Each value in memory as the text the phone keeps: what an answer is compared with. */
const texts = new Map<string, string>();
/** The text the phone has for each entry, as far as this session knows; whoever is signed in, so a write still to come isn't lost. */
const onPhone = new Map<string, string>();
const inFlight = new Map<string, Promise<unknown>>();
/** What the network has answered since this person signed in or opened the app, unlike what a launch before left on the phone. */
const answeredKeys = new Set<string>();
const listeners = new Map<string, Set<(value: unknown) => void>>();
let owner: string | null = null;
/** The writes to the phone, one after another. */
let writing: Promise<void> = Promise.resolve();

const forgets = new Set<() => void>();
/** Something else kept in memory for the signed-in person (links.ts), forgotten with what is here: `forget` drops it. */
export function onForget(forget: () => void): void {
  forgets.add(forget);
}
function forgetMemory(): void {
  memory.clear();
  texts.clear();
  inFlight.clear();
  answeredKeys.clear();
  forgets.forEach((forget) => forget());
}

/** Whose reads are kept: the signed-in person. Another person, or nobody, forgets what was in memory. */
export function setCacheOwner(userId: string | null): void {
  if (userId === owner) return;
  owner = userId;
  forgetMemory();
}

/**
 * Whoever is signed in now; the answer says whether they still are. Asked before waiting for something of theirs that is
 * kept or shown afterwards: if somebody else signed in meanwhile, it isn't theirs.
 */
export function samePerson(): () => boolean {
  const who = owner;
  return () => owner === who;
}

/** Forgets everything kept, in memory and on the phone: on sign-out. */
export async function clearCache(): Promise<void> {
  forgetMemory();
  // After the writes under way, or one would put back what this takes away.
  const cleared = writing.then(async () => {
    onPhone.clear();
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  });
  writing = cleared.catch(() => undefined);
  await cleared;
}

const scoped = (key: string) => (owner ? `${owner}:${key}` : null);

/** What was kept for `key` this session, at once; undefined when nothing was. */
export function peekCache<T>(key: string): T | undefined {
  const k = scoped(key);
  return k ? (memory.get(k) as T | undefined) : undefined;
}

/** What was kept for `key`, from memory or the phone; undefined when nothing was or it can't be read. */
export async function readCache<T>(key: string): Promise<T | undefined> {
  const k = scoped(key);
  if (!k) return undefined;
  if (memory.has(k)) return memory.get(k) as T;
  try {
    const raw = await AsyncStorage.getItem(PREFIX + k);
    if (raw === null || memory.has(k)) return memory.get(k) as T | undefined;
    const value = JSON.parse(raw) as T;
    memory.set(k, value);
    texts.set(k, raw);
    onPhone.set(k, raw);
    return value;
  } catch {
    return undefined;
  }
}

/**
 * Keeps `value` for `key`, and tells every screen showing it. Returns what is kept: the object from before when
 * `value` says the same, and then nobody is told. A screen shows what this returns.
 */
export function writeCache<T>(key: string, value: T): T {
  const k = scoped(key);
  if (!k) return value;
  const text = JSON.stringify(value);
  const same = memory.has(k) && texts.get(k) === text;
  if (!same) {
    memory.set(k, value);
    texts.set(k, text);
    listeners.get(k)?.forEach((l) => l(value));
  }
  // One write at a time, so the index isn't read and written by two at once. A full phone only loses the copy.
  writing = writing.then(() => store(k, text)).catch(() => undefined);
  return same ? (memory.get(k) as T) : value;
}

/** Puts `k` last among those to drop, and writes its text unless the phone has it. */
async function store(k: string, text: string): Promise<void> {
  const raw = await AsyncStorage.getItem(INDEX);
  const before = raw ? (JSON.parse(raw) as string[]) : [];
  if (onPhone.get(k) !== text || !before.includes(k)) {
    // Not known while it is written: a write that fails is tried again by the next answer.
    onPhone.delete(k);
    await AsyncStorage.setItem(PREFIX + k, text);
    onPhone.set(k, text);
  }
  if (before[before.length - 1] === k) return;
  const index = [...before.filter((x) => x !== k), k];
  const dropped = index.splice(0, Math.max(0, index.length - MAX_STORED));
  await AsyncStorage.setItem(INDEX, JSON.stringify(index));
  dropped.forEach((d) => onPhone.delete(d));
  if (dropped.length) await AsyncStorage.multiRemove(dropped.map((d) => PREFIX + d));
}

/** Waits for the writes to the phone started so far (tests). */
export const cacheWritten = () => writing;

/**
 * Runs `fetch` for `key`, once however many screens ask at the same time, and keeps its answer: what was kept, if it says
 * the same. An answer that arrives once somebody else is signed in, or nobody, is given to whoever asked and kept nowhere.
 */
export function fetchShared<T>(key: string, fetch: () => Promise<T>): Promise<T> {
  const k = scoped(key) ?? key;
  const running = inFlight.get(k) as Promise<T> | undefined;
  if (running) return running;
  const still = samePerson();
  const p = fetch()
    .then((value) => {
      if (!still()) return value;
      answeredKeys.add(k);
      return writeCache(key, value);
    })
    .finally(() => {
      if (inFlight.get(k) === p) inFlight.delete(k);
    });
  inFlight.set(k, p);
  return p;
}

/**
 * Waits for the read of `key` in progress, if there is one, however it ends. A screen that knows the data just
 * changed waits for it before reading again, so an answer from before the change can't land after the new one.
 */
export async function readsSettled(key: string): Promise<void> {
  const running = inFlight.get(scoped(key) ?? key);
  if (running) await running.catch(() => undefined);
}

/** Calls `onValue` whenever another screen keeps a new value for `key`. */
export function watchCache<T>(key: string, onValue: (value: T) => void): () => void {
  const k = scoped(key);
  if (!k) return () => undefined;
  const set = listeners.get(k) ?? new Set();
  set.add(onValue as (value: unknown) => void);
  listeners.set(k, set);
  return () => {
    set.delete(onValue as (value: unknown) => void);
    if (!set.size) listeners.delete(k);
  };
}

/**
 * What `fetch` gives for `key`, shown at once from what was kept (memory, then the phone) and read again on every
 * mount and `reload`. `loading` means what it always did, a read in progress: a screen that shows what it has
 * while loading (`loading && !data.length`) opens at once; one that waits for the answer (a «not found») still waits.
 * With no key, `empty`. `ready` says something is known for this key: kept from before, or the network has answered
 * (or failed); a gate that must not guess (the way in) waits for it rather than for the network. A list that may be
 * empty waits with `stillUnknown`, not on `loading`. `answered` says the network itself has, since this key was opened:
 * an empty answer is then the truth, not something still unread. `answeredThisLaunch` says it has since the app opened,
 * on whichever screen: for what must not be said from an earlier launch.
 */
export function useCached<T>(key: string | null, fetch: (() => Promise<T>) | null, empty: T) {
  const [data, setData] = useState<T>(() => (key ? (peekCache<T>(key) ?? empty) : empty));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readyFor, setReadyFor] = useState<string | null>(() => (key && peekCache<T>(key) !== undefined ? key : null));
  const [answeredFor, setAnsweredFor] = useState<string | null>(null);
  const emptyRef = useRef(empty);
  const current = useRef(key);
  current.current = key;
  /** The key the network has answered for: what the phone kept no longer replaces it. */
  const fresh = useRef<string | null>(null);
  const again = useRef<() => Promise<void>>(async () => undefined);

  const load = useCallback(async () => {
    if (!key || !fetch) {
      setData(emptyRef.current);
      setLoading(false);
      return;
    }
    setLoading(true);
    const still = samePerson();
    // Asked by who was signed in before: a screen still here shows nothing of theirs, and asks as who is here now.
    const theirs = () => {
      if (still()) return false;
      if (owner && current.current === key) void again.current();
      return true;
    };
    let left = false;
    try {
      const value = await fetchShared(key, fetch);
      left = theirs();
      if (left || current.current !== key) return;
      fresh.current = key;
      setData(value);
      setAnsweredFor(key);
      setError(null);
    } catch (e) {
      left = theirs();
      if (!left && current.current === key) setError(describeError(e).text);
    } finally {
      if (!left && current.current === key) {
        setLoading(false);
        setReadyFor(key);
      }
    }
    // `fetch` follows `key`: a new key is a new read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fetch]);
  again.current = load;

  useEffect(() => {
    fresh.current = null;
    setAnsweredFor(null);
    if (!key) return;
    const known = peekCache<T>(key);
    setData(known !== undefined ? known : emptyRef.current);
    if (known !== undefined) setReadyFor(key);
    // From the phone, unless the network answered first.
    else
      void readCache<T>(key).then((stored) => {
        if (stored === undefined || current.current !== key || fresh.current === key) return;
        setData(stored);
        setReadyFor(key);
      });
    return watchCache<T>(key, (value) => current.current === key && setData(value));
  }, [key]);

  useEffect(() => {
    void load();
    // What couldn't be read while the service was out of reach, and what changed meanwhile.
    return connection.onBack(() => void load());
  }, [load]);

  return {
    data,
    loading,
    error,
    ready: !!key && readyFor === key,
    answered: !!key && answeredFor === key,
    answeredThisLaunch: !!key && answeredKeys.has(scoped(key) ?? key),
    reload: load,
  };
}

/** Whether a list with nothing in it can't be drawn yet: nothing is known, or a read that failed is being tried again. */
export const stillUnknown = (list: { ready: boolean; loading: boolean; error: string | null }) => !list.ready || (list.loading && !!list.error);
