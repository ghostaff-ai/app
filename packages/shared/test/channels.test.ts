import { createClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { instagramLinkUrl, linkCodeIn, linkMessage, listMyChannelLinks, offeredChannels, removeChannelLink, startChannelLink, whatsappLinkUrl } from '../src/services';

// Linking a person's WhatsApp or Instagram (whatsapp-instagram-channels.md).

/** A real supabase-js client answering each table or function from `answers`, recording what it was sent. */
function fakeClient(answers: Record<string, (url: URL, body: unknown) => unknown>) {
  const sent: { name: string; url: URL; body: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const name = url.pathname.replace(/^\/rest\/v1\/(rpc\/)?/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    sent.push({ name, url, body });
    return new Response(JSON.stringify(answers[name]!(url, body)), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { client: createClient('http://supabase.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } }), sent };
}

describe('linking a channel', () => {
  it('asks the database for a code for the channel', async () => {
    const { client, sent } = fakeClient({ start_channel_link: () => 'K7M2QX' });
    expect(await startChannelLink(client, 'whatsapp')).toBe('K7M2QX');
    expect(sent).toMatchObject([{ name: 'start_channel_link', body: { channel: 'whatsapp' } }]);
  });

  it('removes the link of that channel', async () => {
    const { client, sent } = fakeClient({ remove_channel_link: () => null });
    await removeChannelLink(client, 'whatsapp');
    expect(sent).toMatchObject([{ name: 'remove_channel_link', body: { channel: 'whatsapp' } }]);
  });

  it('lists the person\'s links', async () => {
    const { client } = fakeClient({
      channel_links: () => [{ channel: 'whatsapp', external_id: '+34600111222', space_id: null, linked_at: '2026-12-01T10:00:00Z' }],
    });
    expect(await listMyChannelLinks(client)).toEqual([{ channel: 'whatsapp', externalId: '+34600111222', spaceId: null, linkedAt: '2026-12-01T10:00:00Z' }]);
  });

  it('opens WhatsApp on the number with the message written, which the engine reads back', () => {
    const url = new URL(whatsappLinkUrl('+1 555-010-0000', 'K7M2QX'));
    expect(url.origin + url.pathname).toBe('https://wa.me/15550100000');
    const text = url.searchParams.get('text')!;
    expect(text).toBe(linkMessage('K7M2QX'));
    expect(linkCodeIn(text)).toBe('K7M2QX');
  });

  it('opens a DM to Ghostaff\'s Instagram account', () => {
    expect(instagramLinkUrl('ghostaff.ai')).toBe('https://ig.me/m/ghostaff.ai');
    expect(instagramLinkUrl('@ghostaff.ai')).toBe('https://ig.me/m/ghostaff.ai');
  });

  it('finds a code typed by hand, in any case, and nothing in other messages', () => {
    expect(linkCodeIn('vincular k7m2qx')).toBe('K7M2QX');
    expect(linkCodeIn('  Vincular K7M2QX.  ')).toBe('K7M2QX');
    expect(linkCodeIn('mira esta foto')).toBeNull();
    expect(linkCodeIn('vincular')).toBeNull();
    expect(linkCodeIn('vincular K7M2QXY')).toBeNull();
    expect(linkCodeIn('desvincular K7M2QX')).toBeNull();
    // A forwarded text that only mentions the word is kept as text, never spent as a code.
    expect(linkCodeIn('Hay que vincular cuenta nueva')).toBeNull();
    expect(linkCodeIn('vincular equipo y luego llamar')).toBeNull();
    expect(linkCodeIn('Hola Ghostaff vincular K7M2QX!')).toBe('K7M2QX');
  });
});

describe('what the engine offers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the number and the account, and an engine older than Instagram as no account', async () => {
    const engine = { url: 'http://engine.test', token: async () => 't' };
    vi.stubGlobal('fetch', async () => Response.json({ whatsapp: { number: '+15551234567' }, instagram: { username: 'ghostaff.ai' } }));
    expect(await offeredChannels(engine)).toEqual({ whatsapp: { number: '+15551234567' }, instagram: { username: 'ghostaff.ai' } });
    vi.stubGlobal('fetch', async () => Response.json({ whatsapp: null }));
    expect(await offeredChannels(engine)).toEqual({ whatsapp: null, instagram: null });
  });
});
