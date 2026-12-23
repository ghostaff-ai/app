import AsyncStorage from '@react-native-async-storage/async-storage';
import { describeError } from '@ghostaff/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { connection } from './connection';

// What the app last read, kept so a screen shows it at once and refreshes underneath (app-speed.md, step 2):
// in memory for this session, and on the phone (the browser's storage on the web) for the next launch. One
// person's at a time: keys carry who is signed in (setCacheOwner), and signing out wipes it all (clearCache).
// Only reads are kept; every write still goes to the database, and the next read replaces what is here.

const PREFIX = 'ghostaff.cache.';
const INDEX = `${PREFIX}index`;
/** At most this many entries stay on the phone, the least recently written dropped first: Android's storage stops at 6 MB. */
const MAX_STORED = 60;

const memory = new Map<string, unknown>();
const inFlight = new Map<string, Promise<unknown>>();
const listeners = new Map<string, Set<(value: unknown) => void>>();
let owner: string | null = null;

const forgets = new Set<() => void>();
/** Something else kept in memory for the signed-in person (links.ts), forgotten with what is here: `forget` drops it. */
export function onForget(forget: () => void): void {
  forgets.add(forget);
}
function forgetMemory(): void {
  memory.clear();
  inFlight.clear();
  forgets.forEach((forget) => forget());
}

/** Whose reads are kept: the signed-in person. Another person, or nobody, forgets what was in memory. */
export function setCacheOwner(userId: string | null): void {
  if (userId === owner) return;
  owner = userId;
  forgetMemory();
}

/** Forgets everything kept, in memory and on the phone: on sign-out. */
export async function clearCache(): Promise<void> {
  forgetMemory();
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
  if (keys.length) await AsyncStorage.multiRemove(keys);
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
    return value;
  } catch {
    return undefined;
  }
}

let writing: Promise<void> = Promise.resolve();

/** Keeps `value` for `key`, and tells every screen showing it. */
export function writeCache<T>(key: string, value: T): void {
  const k = scoped(key);
  if (!k) return;
  memory.set(k, value);
  listeners.get(k)?.forEach((l) => l(value));
  // One write at a time, so the index isn't read and written by two at once. A full phone only loses the copy.
  writing = writing.then(() => store(k, value)).catch(() => undefined);
}

async function store(k: string, value: unknown): Promise<void> {
  const index = ((await AsyncStorage.getItem(INDEX).then((r) => (r ? (JSON.parse(r) as string[]) : []))) ?? []).filter((x) => x !== k);
  index.push(k);
  const dropped = index.splice(0, Math.max(0, index.length - MAX_STORED));
  await AsyncStorage.setItem(PREFIX + k, JSON.stringify(value));
  await AsyncStorage.setItem(INDEX, JSON.stringify(index));
  if (dropped.length) await AsyncStorage.multiRemove(dropped.map((d) => PREFIX + d));
}

/** Waits for the writes to the phone started so far (tests). */
export const cacheWritten = () => writing;

/** Runs `fetch` for `key`, once however many screens ask at the same time, and keeps its answer. */
export function fetchShared<T>(key: string, fetch: () => Promise<T>): Promise<T> {
  const k = scoped(key) ?? key;
  const running = inFlight.get(k) as Promise<T> | undefined;
  if (running) return running;
  const p = fetch()
    .then((value) => {
      writeCache(key, value);
      return value;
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
 * (or failed); a gate that must not guess (the way in) waits for it rather than for the network.
 */
export function useCached<T>(key: string | null, fetch: (() => Promise<T>) | null, empty: T) {
  const [data, setData] = useState<T>(() => (key ? (peekCache<T>(key) ?? empty) : empty));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readyFor, setReadyFor] = useState<string | null>(() => (key && peekCache<T>(key) !== undefined ? key : null));
  const emptyRef = useRef(empty);
  const current = useRef(key);
  current.current = key;
  /** The key the network has answered for: what the phone kept no longer replaces it. */
  const fresh = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!key || !fetch) {
      setData(emptyRef.current);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const value = await fetchShared(key, fetch);
      if (current.current !== key) return;
      fresh.current = key;
      setData(value);
      setError(null);
    } catch (e) {
      if (current.current === key) setError(describeError(e).text);
    } finally {
      if (current.current === key) {
        setLoading(false);
        setReadyFor(key);
      }
    }
    // `fetch` follows `key`: a new key is a new read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fetch]);

  useEffect(() => {
    fresh.current = null;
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

  return { data, loading, error, ready: !!key && readyFor === key, reload: load };
}
