// What Ghostaff's WhatsApp and Instagram share, both being Meta's (docs/plans/ongoing/whatsapp-instagram-channels.md):
// the webhook's handshake and signature, reading its JSON without trusting it, and Meta's errors.
// Nothing here logs a body or a token.

import { createHmac, timingSafeEqual } from 'node:crypto';

export const GRAPH = 'https://graph.facebook.com/v23.0';

/** Equal strings, in a time that doesn't tell how much of them matched. */
function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Meta's check when the webhook is set up: `hub.challenge` back when the verify token is ours, else null.
 */
export function verifyChallenge(query: (name: string) => string | undefined, verifyToken: string): string | null {
  const challenge = query('hub.challenge');
  if (query('hub.mode') !== 'subscribe' || !challenge) return null;
  return sameSecret(query('hub.verify_token') ?? '', verifyToken) ? challenge : null;
}

/** Whether `X-Hub-Signature-256` is the app secret's HMAC-SHA256 of the raw body. */
export function signedByMeta(appSecret: string, rawBody: Uint8Array, header: string | undefined): boolean {
  const sent = /^sha256=([0-9a-f]{64})$/i.exec(header ?? '')?.[1];
  if (!sent) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return sameSecret(sent.toLowerCase(), expected);
}

export type Json = Record<string, unknown>;
export const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
export const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A media type without its parameters, lower-cased: «audio/ogg; codecs=opus» is «audio/ogg». */
export const bareType = (v: string | null | undefined) => (v ?? '').split(';')[0]!.trim().toLowerCase();

/** Meta's answer, or an error naming only the channel, the call and its status. */
export async function ok(res: Response, what: string): Promise<Response> {
  if (res.ok) return res;
  await res.body?.cancel().catch(() => {});
  throw new Error(`${what} answered ${res.status}`);
}
