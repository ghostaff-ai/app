// Ghostaff's WhatsApp number through Meta's Cloud API (docs/plans/ongoing/whatsapp-instagram-channels.md):
// the webhook's handshake and signature, its messages read into what the inbox takes (inbox.ts), and
// the three calls the engine makes to Meta: a media file's bytes, a text back, and the blue ticks.
// Nothing here logs a body, a phone number or a token.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { Refusal } from '../connections';
import { readAtMost } from '../transcribe';
import type { ChannelApi, Inbound, InboundContent } from './inbox';

const GRAPH = 'https://graph.facebook.com/v23.0';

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

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
};

/** A file's name in the chat when WhatsApp gives none: «Foto de WhatsApp.jpg». */
function nameFor(kind: string, mediaType: string): string {
  const ext = EXTENSIONS[mediaType];
  const base = kind === 'image' ? 'Foto de WhatsApp' : kind === 'video' ? 'Vídeo de WhatsApp' : kind === 'sticker' ? 'Sticker de WhatsApp' : 'Archivo de WhatsApp';
  return ext ? `${base}.${ext}` : base;
}

/** A shared place as a line with a map link. */
function locationText(l: Json): string | null {
  const lat = Number(l.latitude);
  const lng = Number(l.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const label = [str(l.name), str(l.address)].filter(Boolean).join(', ');
  return `Ubicación${label ? `: ${label}` : ''}\nhttps://maps.google.com/?q=${lat},${lng}`;
}

/** Shared contacts as their names and phones, one per line. */
function contactsText(contacts: unknown[]): string | null {
  const lines = contacts.flatMap((c) => {
    const o = obj(c);
    const name = str(obj(o?.name)?.formatted_name);
    const phones = list(o?.phones).flatMap((p) => str(obj(p)?.phone) ?? []);
    const emails = list(o?.emails).flatMap((e) => str(obj(e)?.email) ?? []);
    return name || phones.length ? [`Contacto: ${[name, ...phones, ...emails].filter(Boolean).join(' · ')}`] : [];
  });
  return lines.length ? lines.join('\n') : null;
}

/** One WhatsApp message as the inbox takes it; null for what isn't a person's message (a reaction, a system notice). */
function contentOf(m: Json): InboundContent | null {
  const type = str(m.type);
  switch (type) {
    case 'text': {
      const body = str(obj(m.text)?.body);
      return body ? { kind: 'text', text: body } : null;
    }
    case 'image':
    case 'video':
    case 'document':
    case 'sticker':
    case 'audio': {
      const media = obj(m[type]);
      const ref = str(media?.id);
      if (!media || !ref) return { kind: 'unsupported' };
      const mediaType = (str(media.mime_type) ?? '').split(';')[0]!.trim().toLowerCase();
      return {
        kind: 'media',
        ref,
        mediaType,
        name: str(media.filename) ?? nameFor(type, mediaType),
        caption: str(media.caption) ?? '',
        // Any audio is kept as a voice note: a recorded one (`voice: true`) or a forwarded file.
        voice: type === 'audio',
      };
    }
    case 'location': {
      const text = locationText(obj(m.location) ?? {});
      return text ? { kind: 'text', text } : { kind: 'unsupported' };
    }
    case 'contacts': {
      const text = contactsText(list(m.contacts));
      return text ? { kind: 'text', text } : { kind: 'unsupported' };
    }
    case 'reaction':
    case 'system':
    case 'request_welcome':
      return null;
    default:
      return { kind: 'unsupported' };
  }
}

/**
 * The person messages in a webhook's body that were sent to our number (`phoneNumberId`): a business
 * account may hold others. Delivery statuses of what we sent are left out.
 */
export function parseWebhook(body: unknown, phoneNumberId: string): Inbound[] {
  const root = obj(body);
  if (str(root?.object) !== 'whatsapp_business_account') return [];
  const out: Inbound[] = [];
  for (const entry of list(root?.entry)) {
    for (const change of list(obj(entry)?.changes)) {
      const c = obj(change);
      const value = obj(c?.value);
      if (str(c?.field) !== 'messages' || str(obj(value?.metadata)?.phone_number_id) !== phoneNumberId) continue;
      for (const raw of list(value?.messages)) {
        const m = obj(raw);
        const id = str(m?.id);
        const from = str(m?.from);
        if (!m || !id || !from || !/^\d{6,15}$/.test(from)) continue;
        const content = contentOf(m);
        if (content) out.push({ channel: 'whatsapp', id, from: `+${from}`, content });
      }
    }
  }
  return out;
}

/** Meta's answer, or an error naming only the call and its status. */
async function ok(res: Response, what: string): Promise<Response> {
  if (res.ok) return res;
  await res.body?.cancel().catch(() => {});
  throw new Error(`whatsapp ${what} answered ${res.status}`);
}

/** Calls to Meta for Ghostaff's number, with a system user's token. */
export function whatsappApi(o: { token: string; phoneNumberId: string; fetch?: typeof fetch }): ChannelApi {
  const f = o.fetch ?? fetch;
  const auth = { Authorization: `Bearer ${o.token}` };
  const send = async (payload: Json, what: string) => {
    const res = await ok(
      await f(`${GRAPH}/${o.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
      }),
      what,
    );
    await res.body?.cancel().catch(() => {});
  };
  return {
    async download(ref, max) {
      const meta = obj(await (await ok(await f(`${GRAPH}/${encodeURIComponent(ref)}`, { headers: auth }), 'media')).json());
      const url = str(meta?.url);
      if (!url || !url.startsWith('https://')) throw new Error('whatsapp media has no https url');
      const size = Number(meta?.file_size);
      const tooLarge = () => new Refusal(413, 'too_large', `over ${max} bytes`);
      if (Number.isFinite(size) && size > max) throw tooLarge();
      const res = await ok(await f(url, { headers: auth }), 'media download');
      const bytes = await readAtMost(res.body, max, tooLarge);
      if (bytes.byteLength === 0) throw new Error('whatsapp media is empty');
      return { bytes, mediaType: (str(meta?.mime_type) ?? '').split(';')[0]!.trim().toLowerCase() };
    },
    sendText: (to, text) => send({ recipient_type: 'individual', to: to.replace(/\D/g, ''), type: 'text', text: { body: text, preview_url: false } }, 'send'),
    markRead: (messageId) => send({ status: 'read', message_id: messageId }, 'read'),
  };
}
