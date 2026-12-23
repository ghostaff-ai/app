import { avatarUrl, fileUrl } from '@ghostaff/shared/services';
import { useCallback, useEffect, useState } from 'react';
import { onForget } from './cache';
import { supabase } from './supabase';

// The links pictures are drawn from: faces, a chat's photos, covers. The buckets are private, so each is signed for
// an hour, with a new token every time: asked again, the same picture is a new address, and the phone and the browser
// download it again. So a link is kept 50 of its 60 minutes and every place that draws the picture shares it.
// Audio isn't here: it is read as it plays, so its link has to last as long as the listening (lib/player.tsx).

const SIGN = { avatars: avatarUrl, documents: fileUrl };
export type PictureBucket = keyof typeof SIGN;

const KEEP_MS = 50 * 60_000;
/** A link this new that doesn't open hasn't expired: another wouldn't open either. */
const NEW_MS = 60_000;

const links = new Map<string, { url: string; at: number }>();
const inFlight = new Map<string, Promise<string>>();

const keyOf = (bucket: PictureBucket, path: string) => `${bucket}/${path}`;

function kept(key: string): string | null {
  const hit = links.get(key);
  return hit && Date.now() - hit.at < KEEP_MS ? hit.url : null;
}

// Whose links they are goes with who is signed in (cache.ts): what was asked for before isn't kept when it arrives.
onForget(() => {
  links.clear();
  inFlight.clear();
});

/** A picture's link: the one kept, else a new one, asked once however many places want it at the same time. */
export function signedLink(bucket: PictureBucket, path: string): Promise<string> {
  const key = keyOf(bucket, path);
  const url = kept(key);
  if (url) return Promise.resolve(url);
  const running = inFlight.get(key);
  if (running) return running;
  const asked = SIGN[bucket](supabase, path)
    .then((signed) => {
      if (inFlight.get(key) === asked) links.set(key, { url: signed, at: Date.now() });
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
