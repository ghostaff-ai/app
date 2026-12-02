// Ghostaff's own Instagram account (docs/plans/ongoing/whatsapp-instagram-channels.md, PR 2): the DMs
// people send it, read into what the inbox takes (inbox.ts), and the calls the engine makes to Meta: an
// attachment's bytes, a text back, and «visto». A new Meta app gets only the unified login (Instagram
// Login is closed to it), so the account is in Ghostaff's business portfolio and the token is its
// system user's, on graph.facebook.com. The handshake and the signature are meta.ts's. Nothing here
// logs a body, a sender's id or a token.

import { Refusal } from '../connections';
import { readAtMost } from '../transcribe';
import type { ChannelApi, Inbound, InboundContent } from './inbox';
import { bareType, GRAPH, type Json, list, obj, ok as metaOk, str } from './meta';

const ok = (res: Response, what: string) => metaOk(res, `instagram ${what}`);

/** Where Meta serves a DM's attachments from: an attachment's URL anywhere else isn't fetched. */
const MEDIA_HOSTS = /(^|\.)(fbcdn\.net|fbsbx\.com|cdninstagram\.com|facebook\.com|instagram\.com)$/i;

/**
 * An attachment's name in the chat, and the media type it likely has (the download's own type wins);
 * empty when only the download can tell.
 */
const ATTACHMENTS: Record<string, { name: string; mediaType: string }> = {
  image: { name: 'Foto de Instagram.jpg', mediaType: 'image/jpeg' },
  video: { name: 'Vídeo de Instagram.mp4', mediaType: 'video/mp4' },
  file: { name: 'Archivo de Instagram', mediaType: '' },
  // A post or a reel sent by DM: Meta hands its media, not its link.
  share: { name: 'Publicación de Instagram', mediaType: '' },
  ig_post: { name: 'Publicación de Instagram', mediaType: '' },
  ig_reel: { name: 'Reel de Instagram.mp4', mediaType: 'video/mp4' },
  reel: { name: 'Reel de Instagram.mp4', mediaType: 'video/mp4' },
};

/** One attachment as the inbox takes it. */
function attachmentOf(a: Json | null, caption: string): InboundContent {
  const type = str(a?.type) ?? '';
  const payload = obj(a?.payload);
  const url = str(payload?.url);
  if (!url) return { kind: 'unsupported' };
  // Any audio is kept as a voice note, as WhatsApp's are.
  if (type === 'audio') return { kind: 'media', ref: url, mediaType: 'audio/mp4', name: 'Audio de Instagram', caption, voice: true };
  const known = ATTACHMENTS[type];
  if (!known) return { kind: 'unsupported' };
  return { kind: 'media', ref: url, mediaType: known.mediaType, name: known.name, caption: caption || (str(payload?.title) ?? ''), voice: false };
}

/** A DM's contents: its text, or each of its attachments with the text as the first one's caption. */
function contentsOf(message: Json): InboundContent[] {
  if (message.is_unsupported === true) return [{ kind: 'unsupported' }];
  const text = str(message.text) ?? '';
  const attachments = list(message.attachments).map(obj);
  if (!attachments.length) return text ? [{ kind: 'text', text }] : [];
  return attachments.map((a, i) => attachmentOf(a, i === 0 ? text : ''));
}

/** The messaging events of an entry: `messaging` as Meta sends them, or `changes` as the dashboard's test does. */
function eventsOf(entry: Json | null): Json[] {
  const messaging = list(entry?.messaging).flatMap((e): Json[] => {
    const o = obj(e);
    return o ? [o] : [];
  });
  const changes = list(entry?.changes).flatMap((c): Json[] => {
    const o = obj(c);
    const value = str(o?.field) === 'messages' ? obj(o?.value) : null;
    return value ? [value] : [];
  });
  return [...messaging, ...changes];
}

/**
 * The DMs in a webhook's body that people sent to our account (`accountId`, its Instagram id). What the
 * account sends itself comes back as an echo and is left out, as are reactions, reads and deleted messages.
 * A DM with several attachments is one inbound each, the first with the DM's own id.
 */
export function parseInstagramWebhook(body: unknown, accountId: string): Inbound[] {
  const root = obj(body);
  if (str(root?.object) !== 'instagram') return [];
  const out: Inbound[] = [];
  for (const entry of list(root?.entry)) {
    for (const event of eventsOf(obj(entry))) {
      const message = obj(event.message);
      const from = str(obj(event.sender)?.id);
      const mid = str(message?.mid);
      if (!message || !mid || !from || !/^\d{1,40}$/.test(from)) continue;
      if (str(obj(event.recipient)?.id) !== accountId || from === accountId) continue;
      if (message.is_echo === true || message.is_deleted === true) continue;
      contentsOf(message).forEach((content, i) => out.push({ channel: 'instagram', id: i === 0 ? mid : `${mid}#${i}`, from, content }));
    }
  }
  return out;
}

/** Calls to Meta for Ghostaff's Instagram account, with its system user's token. */
export function instagramApi(o: { token: string; accountId: string; fetch?: typeof fetch }): ChannelApi {
  const f = o.fetch ?? fetch;
  const send = async (payload: Json, what: string) => {
    const res = await ok(
      await f(`${GRAPH}/${o.accountId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${o.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      what,
    );
    await res.body?.cancel().catch(() => {});
  };
  return {
    async download(ref, max) {
      let url: URL;
      try {
        url = new URL(ref);
      } catch {
        throw new Error('instagram attachment has no url');
      }
      if (url.protocol !== 'https:' || !MEDIA_HOSTS.test(url.hostname)) throw new Error('instagram attachment is not on Meta\'s servers');
      const tooLarge = () => new Refusal(413, 'too_large', `over ${max} bytes`);
      // The URL is Meta's own signed link: our token never goes with it.
      const res = await ok(await f(url), 'media download');
      const size = Number(res.headers.get('content-length'));
      if (Number.isFinite(size) && size > max) {
        await res.body?.cancel().catch(() => {});
        throw tooLarge();
      }
      const bytes = await readAtMost(res.body, max, tooLarge);
      if (bytes.byteLength === 0) throw new Error('instagram media is empty');
      return { bytes, mediaType: bareType(res.headers.get('content-type')) };
    },
    sendText: (to, text) => send({ recipient: { id: to }, message: { text } }, 'send'),
    markRead: (_messageId, from) => send({ recipient: { id: from }, sender_action: 'mark_seen' }, 'read'),
  };
}
