import { avatarUrl, fileUrl } from '@ghostaff/shared/services';
import { useCallback, useEffect, useState } from 'react';
import { onForget, readCache, writeCache } from './cache';
import { supabase } from './supabase';

// The links pictures are drawn from: faces, a chat's photos, covers. The buckets are private, so each is signed for
// an hour, with a new token every time: asked again, the same picture is a new address, and the phone and the browser
// download it again. So a link is kept 50 of its 60 minutes and every place that draws the picture shares it, also after
// the app is opened again: they stay on the phone as one entry of the signed-in person's cache (cache.ts).
// A link opens its picture for whoever holds it, so it is never logged.
// Audio isn't here: it is read as it plays, so its link has to last as long as the listening (lib/player.tsx).

const SIGN = { avatars: avatarUrl, documents: fileUrl };
export type PictureBucket = keyof typeof SIGN;

const KEEP_MS = 50 * 60_000;
/** A link this new that doesn't open hasn't expired: another wouldn't open either. */
const NEW_MS = 60_000;

/** The links kept on the phone, as one entry: the newest, so a long scroll through photos can't fill it. */
const STORED = 'signedLinks';
const MAX_STORED = 100;
/** A screen signs many at once: they are written together, this long after the first. */
const WRITE_MS = 1000;

type Link = { url: string; at: number };
const links = new Map<string, Link>();
const inFlight = new Map<string, Promise<string>>();

const keyOf = (bucket: PictureBucket, path: string) => `${bucket}/${path}`;

/** Not one signed «later» either: the phone's clock was put back, and its age can't be told. */
function lasts({ at }: Link): boolean {
  const age = Date.now() - at;
  return age >= 0 && age < KEEP_MS;
}

function kept(key: string): string | null {
  const hit = links.get(key);
  return hit && lasts(hit) ? hit.url : null;
}

let loading: Promise<void> | null = null;
let writing: ReturnType<typeof setTimeout> | null = null;

/** The links the phone kept from before the app was opened, read once for whoever is signed in. */
function loadKept(): Promise<void> {
  if (loading) return loading;
  const mine: Promise<void> = readCache<Record<string, Link>>(STORED).then((stored) => {
    // Someone else signed in, or this person left, while it was read.
    if (loading !== mine) return;
    for (const [key, link] of Object.entries(stored ?? {})) if (lasts(link)) links.set(key, link);
  });
  loading = mine;
  return mine;
}

function keepOnPhone(): void {
  writing ??= setTimeout(() => {
    writing = null;
    const newest = [...links].filter(([, link]) => lasts(link)).sort(([, a], [, b]) => b.at - a.at);
    writeCache(STORED, Object.fromEntries(newest.slice(0, MAX_STORED)));
  }, WRITE_MS);
}

// Whose links they are goes with who is signed in (cache.ts): what was asked for before isn't kept when it arrives.
onForget(() => {
  links.clear();
  inFlight.clear();
  loading = null;
  if (writing) clearTimeout(writing);
  writing = null;
});

/** A picture's link: the one kept, else a new one, asked once however many places want it at the same time. */
export function signedLink(bucket: PictureBucket, path: string): Promise<string> {
  const key = keyOf(bucket, path);
  const url = kept(key);
  if (url) return Promise.resolve(url);
  const running = inFlight.get(key);
  if (running) return running;
  const asked: Promise<string> = loadKept()
    .then(async () => {
      const stored = inFlight.get(key) === asked ? kept(key) : null;
      if (stored) return stored;
      const signed = await SIGN[bucket](supabase, path);
      if (inFlight.get(key) === asked) {
        links.set(key, { url: signed, at: Date.now() });
        keepOnPhone();
      }
      return signed;
    })
    .finally(() => {
      if (inFlight.get(key) === asked) inFlight.delete(key);
    });
  inFlight.set(key, asked);
  return asked;
}

/** Another link for one that didn't open, unless it is so new that it can't have expired: null then. */
function renewed(bucket: PictureBucket, path: string, failed: string): Promise<string | null> {
  const key = keyOf(bucket, path);
  const hit = links.get(key);
  if (hit?.url === failed) {
    if (Date.now() - hit.at < NEW_MS) return Promise.resolve(null);
    links.delete(key);
  }
  return signedLink(bucket, path);
}

/**
 * A picture's link for a component, there on its first render when it is kept; null while it loads or with no path.
 * `failed` goes to the picture's onError: a link that ran out while the screen stayed open is asked again.
 */
export function useSignedLink(bucket: PictureBucket, path: string | null | undefined): { url: string | null; failed: () => void } {
  const key = path ? keyOf(bucket, path) : null;
  const [shown, setShown] = useState<{ key: string; url: string } | null>(() => {
    const url = key && kept(key);
    return url ? { key, url } : null;
  });
  const url = key === null ? null : shown?.key === key ? shown.url : kept(key);

  useEffect(() => {
    if (!path || !key) return;
    let alive = true;
    signedLink(bucket, path)
      .then((u) => alive && setShown((s) => (s?.key === key ? s : { key, url: u })))
      .catch((e: unknown) => console.warn('[links] not signed', e));
    return () => {
      alive = false;
    };
  }, [bucket, path, key]);

  const failed = useCallback(() => {
    if (!path || !key || !url) return;
    renewed(bucket, path, url)
      .then((u) => u && setShown((s) => (s && s.key !== key ? s : { key, url: u })))
      .catch((e: unknown) => console.warn('[links] not signed again', e));
  }, [bucket, path, key, url]);

  return { url, failed };
}
