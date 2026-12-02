import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { REPLIES } from '../src/channels/inbox';
import { instagramApi, parseInstagramWebhook } from '../src/channels/instagram';
import { MemoryVault } from '../src/vault';
import { ANA, CHAT, docOf, fixture, IG_ACCOUNT, type Setup, setup, VERIFY, voiceOf } from './fixtures/channels';

// Ghostaff's Instagram account (whatsapp-instagram-channels.md, PR 2): DMs people send it, in the shape of
// Meta's messaging webhook. The inbox behind it is WhatsApp's (whatsapp.test.ts covers batches and retries).

const IGSID = '1234567890123456';
const ig = (name: string) => fixture(name, 'instagram');
const cdn = (n: number) => `https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=${n}&signature=AbCdEf`;
const anaOnInstagram = () => new Map([[IGSID, { userId: ANA, spaceId: null }]]);

/** A text DM from `from` to our account. */
function dm(text: string, mid = `mid.${Math.random()}`, from = IGSID) {
  return { object: 'instagram', entry: [{ id: IG_ACCOUNT, time: 1, messaging: [{ sender: { id: from }, recipient: { id: IG_ACCOUNT }, timestamp: 1, message: { mid, text } }] }] };
}

function instagram(o: Setup = {}) {
  const s = setup(o);
  return { ...s, post: (body: unknown, signature?: string) => s.post(body, signature, 'instagram') };
}

describe('the Instagram webhook', () => {
  it('answers Meta\'s challenge only with our verify token, and needs the app\'s signature', async () => {
    const { app, post, messages } = instagram({ links: anaOnInstagram() });
    const ok = await app.request(`/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=42`);
    expect(await ok.text()).toBe('42');
    expect((await app.request('/webhooks/instagram?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42')).status).toBe(403);
    expect((await post(dm('hola'), 'sha256=' + '0'.repeat(64))).status).toBe(401);
    expect(messages).toHaveLength(0);
  });

  it('is off when only WhatsApp is configured', async () => {
    const whatsappOnly = createApp({
      store: {} as never,
      vault: new MemoryVault(),
      checks: {} as never,
      userFromToken: async (t) => (t === 'token' ? ANA : null),
      chat: {} as never,
      accounts: {} as never,
      actions: {} as never,
      channels: { whatsapp: { appSecret: 's', verifyToken: VERIFY, phoneNumberId: '1', number: '+15551234567', api: {} as never }, store: {} as never },
    });
    expect((await whatsappOnly.request(`/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1`)).status).toBe(404);
    expect((await whatsappOnly.request('/webhooks/instagram', { method: 'POST', body: '{}' })).status).toBe(404);
    const offered = await whatsappOnly.request('/channels', { headers: { Authorization: 'Bearer token' } });
    expect(await offered.json()).toEqual({ whatsapp: { number: '+15551234567' }, instagram: null });
  });
});

describe('reading what Meta sends', () => {
  const one = (name: string) => parseInstagramWebhook(ig(name), IG_ACCOUNT);

  it('reads a text, a photo, a reel and an audio sent to our account', () => {
    expect(one('text')).toEqual([{ channel: 'instagram', id: 'aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQx_TEXT', from: IGSID, content: { kind: 'text', text: 'Mira esta receta' } }]);
    expect(one('image')[0]!.content).toEqual({ kind: 'media', ref: cdn(1), mediaType: 'image/jpeg', name: 'Foto de Instagram.jpg', caption: '', voice: false });
    expect(one('reel')[0]!.content).toEqual({ kind: 'media', ref: cdn(2), mediaType: 'video/mp4', name: 'Reel de Instagram.mp4', caption: 'Croquetas de la abuela', voice: false });
    expect(one('audio')[0]!.content).toMatchObject({ kind: 'media', ref: cdn(3), voice: true });
    expect(one('file')[0]!.content).toMatchObject({ kind: 'media', ref: cdn(4), mediaType: '', name: 'Archivo de Instagram' });
  });

  it('makes one inbound per attachment, the text going with the first', () => {
    expect(one('two-photos').map((i) => [i.id, i.content.kind === 'media' ? [i.content.ref, i.content.caption] : null])).toEqual([
      ['aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQx_TWO', [cdn(5), 'Las dos facturas']],
      ['aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQx_TWO#1', [cdn(6), '']],
    ]);
  });

  it('leaves out our own echoes, reactions, deleted messages and DMs to another account', () => {
    for (const name of ['echo', 'reaction', 'deleted', 'other-account']) expect(one(name)).toEqual([]);
    expect(parseInstagramWebhook(ig('text'), '17841499999999999')).toEqual([]);
    expect(parseInstagramWebhook({ object: 'whatsapp_business_account', entry: [] }, IG_ACCOUNT)).toEqual([]);
    expect(parseInstagramWebhook(null, IG_ACCOUNT)).toEqual([]);
  });

  it('marks what it can\'t keep: a story mention, a message Instagram itself doesn\'t support', () => {
    expect(one('story-mention')[0]!.content).toEqual({ kind: 'unsupported' });
    expect(one('unsupported')[0]!.content).toEqual({ kind: 'unsupported' });
  });

  it('reads the `changes` shape too', () => {
    expect(one('changes')).toEqual([{ channel: 'instagram', id: 'aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQx_CHANGES', from: IGSID, content: { kind: 'text', text: 'desde changes' } }]);
  });
});

describe('linking an Instagram sender', () => {
  it('links the sender\'s Instagram-scoped id with a live code, in Instagram\'s words', async () => {
    const { post, links, sentTexts, messages } = instagram();
    expect((await post(dm('Hola Ghostaff, vincular K7M2QX'))).status).toBe(200);
    expect(links.get(IGSID)).toEqual({ userId: ANA, spaceId: null });
    expect(sentTexts).toEqual([{ to: IGSID, text: REPLIES.linked('Personal') }]);
    expect(messages).toHaveLength(0);
  });

  it('tells a stranger to connect Instagram from the app, once, and keeps nothing', async () => {
    const { post, sentTexts, messages, downloads } = instagram();
    await post(dm('hola'));
    await post(ig('image'));
    expect(sentTexts).toEqual([{ to: IGSID, text: REPLIES.stranger('instagram') }]);
    expect(messages).toHaveLength(0);
    expect(downloads).toHaveLength(0);
  });
});

describe('what a linked person sends by DM', () => {
  it('writes a text into Dirección\'s chat as them, marks it seen and starts the answer', async () => {
    const { post, messages, read, kicked } = instagram({ links: anaOnInstagram() });
    expect((await post(ig('text'))).status).toBe(200);
    expect(messages[0]).toMatchObject({ threadId: CHAT, authorUserId: ANA, parts: [{ type: 'text', text: 'Mira esta receta' }] });
    expect(read).toEqual(['aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQx_TEXT']);
    expect(kicked).toEqual([{ userId: ANA, threadId: CHAT, messageId: messages[0]!.id }]);
  });

  it('keeps a reel as a video with its title', async () => {
    const { post, messages, files } = instagram({ links: anaOnInstagram(), media: { [cdn(2)]: { bytes: new Uint8Array([0, 0, 0, 24]), mediaType: 'video/mp4' } } });
    await post(ig('reel'));
    expect(messages[0]!.parts).toContainEqual({ type: 'text', text: 'Croquetas de la abuela' });
    expect(docOf(messages[0]!)).toMatchObject({ name: 'Reel de Instagram.mp4', mediaType: 'video/mp4', size: 4 });
    expect(files.size).toBe(1);
  });

  it('keeps an audio as a voice note', async () => {
    const { post, messages } = instagram({ links: anaOnInstagram(), media: { [cdn(3)]: { bytes: new Uint8Array([1, 2, 3]), mediaType: 'audio/mp4' } } });
    await post(ig('audio'));
    expect(voiceOf(messages[0]!)).toMatchObject({ type: 'voice', mediaType: 'audio/mp4', transcription: 'pending' });
  });

  it('keeps a file whose type only the download tells, when it is one the chat takes', async () => {
    const pdf = instagram({ links: anaOnInstagram(), media: { [cdn(4)]: { bytes: new Uint8Array([0x25, 0x50]), mediaType: 'application/pdf' } } });
    await pdf.post(ig('file'));
    expect(docOf(pdf.messages[0]!)).toMatchObject({ name: 'Archivo de Instagram', mediaType: 'application/pdf' });

    const exe = instagram({ links: anaOnInstagram(), media: { [cdn(4)]: { bytes: new Uint8Array([0x4d, 0x5a]), mediaType: 'application/x-msdownload' } } });
    await exe.post(ig('file'));
    expect(exe.messages).toHaveLength(0);
    expect(exe.sentTexts).toEqual([{ to: IGSID, text: REPLIES.notSaved('este tipo de archivo todavía no lo guardo') }]);
  });

  it('stores both photos of a DM, the text with the first', async () => {
    const jpeg = { bytes: new Uint8Array([0xff, 0xd8]), mediaType: 'image/jpeg' };
    const { post, messages, kicked } = instagram({ links: anaOnInstagram(), media: { [cdn(5)]: jpeg, [cdn(6)]: jpeg } });
    await post(ig('two-photos'));
    expect(messages).toHaveLength(2);
    expect(messages[0]!.parts).toContainEqual({ type: 'text', text: 'Las dos facturas' });
    expect(messages[1]!.parts.some((p) => p.type === 'text')).toBe(false);
    expect(kicked).toHaveLength(2);
  });
});

describe('the calls to Meta for Instagram', () => {
  function meta(answers: Record<string, () => Response>) {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, ...(init ? { init } : {}) });
      const answer = Object.entries(answers).find(([prefix]) => url.startsWith(prefix));
      return answer ? answer[1]() : new Response('{}', { status: 404 });
    }) as typeof fetch;
    return { api: instagramApi({ token: 'system-user-token', accountId: IG_ACCOUNT, fetch: f }), calls };
  }

  it('downloads an attachment from Meta\'s CDN without our token, typed by the download', async () => {
    const { api, calls } = meta({ 'https://lookaside.fbsbx.com/': () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg; charset=binary' } }) });
    expect(await api.download(cdn(1), 10)).toEqual({ bytes: new Uint8Array([1, 2, 3]), mediaType: 'image/jpeg' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init).toBeUndefined();
  });

  it('fetches nothing off Meta\'s servers or without https', async () => {
    const { api, calls } = meta({});
    await expect(api.download('https://evil.example/x.jpg', 10)).rejects.toThrow('not on Meta\'s servers');
    await expect(api.download('http://lookaside.fbsbx.com/x', 10)).rejects.toThrow('not on Meta\'s servers');
    await expect(api.download('https://fbsbx.com.evil.example/x', 10)).rejects.toThrow('not on Meta\'s servers');
    await expect(api.download('not a url', 10)).rejects.toThrow('no url');
    expect(calls).toHaveLength(0);
  });

  it('refuses an attachment over the limit, by its length or while reading it', async () => {
    const declared = meta({ 'https://lookaside.fbsbx.com/': () => new Response(new Uint8Array(5), { headers: { 'Content-Length': '50' } }) });
    await expect(declared.api.download(cdn(1), 10)).rejects.toMatchObject({ status: 413 });
    const lying = meta({ 'https://lookaside.fbsbx.com/': () => new Response(new Uint8Array(20)) });
    await expect(lying.api.download(cdn(1), 10)).rejects.toMatchObject({ status: 413 });
  });

  it('sends a text and «visto» to the sender, from our account, with the token', async () => {
    const { api, calls } = meta({ [`https://graph.facebook.com/v23.0/${IG_ACCOUNT}/messages`]: () => Response.json({ recipient_id: IGSID, message_id: 'm' }) });
    await api.sendText(IGSID, 'Listo.');
    await api.markRead('mid.1', IGSID);
    expect(calls.map((c) => JSON.parse(String(c.init?.body)))).toEqual([
      { recipient: { id: IGSID }, message: { text: 'Listo.' } },
      { recipient: { id: IGSID }, sender_action: 'mark_seen' },
    ]);
    expect(calls.map((c) => (c.init?.headers as Record<string, string>).Authorization)).toEqual(['Bearer system-user-token', 'Bearer system-user-token']);
  });

  it('throws naming only the call and its status', async () => {
    const { api } = meta({ 'https://graph.facebook.com/': () => new Response('{"error":{"message":"secret detail"}}', { status: 400 }) });
    await expect(api.sendText(IGSID, 'x')).rejects.toThrow(/^instagram send answered 400$/);
  });
});
