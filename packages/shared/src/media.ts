// What a person watches or looks at on a card before answering (docs/plans/ongoing/card-media.md): the video or
// the picture itself, played inside the app, on a decision or on a tray's item. Nothing is copied into
// Ghostaff: a file stays in the organisation's own Google Cloud bucket and the engine signs a link to it that
// ends in an hour (apps/engine/src/cardMedia.ts); an Instagram post plays in Instagram's own player. The agent
// writes them as `medios` (record/media.ts). Pure, no I/O.

export type CardMedia =
  /**
   * `url` is `gs://<bucket>/<object>`: only the engine, as the organisation's account, can open it. Or, for an
   * image, `imagen:<name>`: the newest image under that name the card's agent posted in its chats (agent-images.md).
   */
  | { kind: 'video' | 'image'; url: string }
  /** `url` is the post's page, `https://www.instagram.com/reel/<code>/`. */
  | { kind: 'instagram'; url: string };

/** What one card carries at most: an Instagram carousel's worth. */
export const MEDIA_LIMIT = 10;

const GS = /^gs:\/\/([a-z0-9][a-z0-9._-]{1,220}[a-z0-9])\/([^\u0000-\u001f]{1,1000})$/;
const VIDEO = /\.(mp4|m4v|mov)$/i;
const IMAGE = /\.(jpe?g|png|webp|gif)$/i;
const OWN_IMAGE = /^imagen:([^\u0000-\u001f/]{1,200}\.(?:jpe?g|png|webp))$/i;
const INSTAGRAM = /^https:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})\/?(?:[?#]\S*)?$/;

/** A `gs://` address in its two parts, or null. */
export function bucketObject(url: string): { bucket: string; object: string } | null {
  const m = GS.exec(url);
  return m ? { bucket: m[1]!, object: m[2]! } : null;
}

/** The name in an `imagen:<name>` address (an image the card's agent posted), or null. */
export function ownImageName(url: string): string | null {
  return OWN_IMAGE.exec(url)?.[1] ?? null;
}

/** One address as the app plays it. Throws, in words the agent can act on, for anything it can't. */
export function mediaFrom(address: string): CardMedia {
  const ig = INSTAGRAM.exec(address);
  if (ig) return { kind: 'instagram', url: `https://www.instagram.com/${ig[1] === 'p' ? 'p' : 'reel'}/${ig[2]}/` };
  if (ownImageName(address)) return { kind: 'image', url: address };
  if (address.startsWith('imagen:')) throw new Error(`«${address}» debe ser imagen: y el nombre de una imagen tuya de tu chat, acabado en .png, .jpg o .webp`);
  if (!bucketObject(address)) throw new Error(`«${address}» debe ser gs://bucket/fichero, imagen:<nombre> o la dirección de una publicación de Instagram`);
  if (VIDEO.test(address)) return { kind: 'video', url: address };
  if (IMAGE.test(address)) return { kind: 'image', url: address };
  throw new Error(`«${address}» debe acabar en .mp4, .mov, .jpg, .png, .webp o .gif`);
}

/** Instagram's own player for a post: what the app puts in a frame. */
export const instagramPlayer = (url: string): string => `${url}embed/`;

/** Stored media, only what this app can play: a kind added later is left out instead of crashing it. */
export function playableMedia(raw: unknown): CardMedia[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m): CardMedia[] => {
    const x = m as Partial<CardMedia> | null;
    if (!x || typeof x.url !== 'string') return [];
    try {
      const read = mediaFrom(x.url);
      return read.kind === x.kind ? [read] : [];
    } catch {
      return [];
    }
  });
}
