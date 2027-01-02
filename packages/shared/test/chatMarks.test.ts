import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { describeError, markOf, muteHolds, pinnedCount } from '../src';
import { getPushSettings, listChatMarks, setChatMute, setChatPinned, setChatUnread } from '../src/services';

// Holding a chat in Equipo (chat-like-whatsapp.md, 2026-12-12): pin, silence, mark unread.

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

const later = new Date(Date.now() + 3_600_000).toISOString();
const ended = new Date(Date.now() - 60_000).toISOString();

describe('a person\'s marks on their chats', () => {
  it('merges pins, unread marks and silences per chat, leaving out ended silences and empty rows', async () => {
    const { client, sent } = fakeClient({
      chat_marks: () => [
        { agent_id: 'a1', pinned_at: '2026-12-12T10:00:00Z', unread: false },
        { agent_id: null, pinned_at: null, unread: true },
        { agent_id: 'a3', pinned_at: null, unread: false },
      ],
      push_mutes: () => [
        { agent_id: 'a1', until: null },
        { agent_id: 'a2', until: later },
        { agent_id: 'a4', until: ended },
      ],
    });
    expect(await listChatMarks(client, 'o')).toEqual([
      { agentId: 'a1', pinnedAt: '2026-12-12T10:00:00Z', unread: false, muted: 'always' },
      { agentId: null, pinnedAt: null, unread: true, muted: null },
      { agentId: 'a2', pinnedAt: null, unread: false, muted: later },
    ]);
    const mutes = sent.find((s) => s.name === 'push_mutes')!.url.searchParams;
    expect(mutes.get('org_id')).toBe('eq.o');
    expect(mutes.get('kind')).toBe('eq.chat');
    expect(sent.find((s) => s.name === 'chat_marks')!.url.searchParams.get('org_id')).toBe('eq.o');
  });

  it('changes each through its database function', async () => {
    const { client, sent } = fakeClient({ set_chat_pinned: () => null, set_chat_unread: () => null, set_chat_muted: () => null });
    await setChatPinned(client, { orgId: 'o', agentId: 'a1', pinned: true });
    await setChatUnread(client, { orgId: 'o', agentId: null, unread: true });
    await setChatMute(client, { orgId: 'o', agentId: 'a1', length: 'week' });
    await setChatMute(client, { orgId: 'o', agentId: null, length: null });
    expect(sent.map((s) => [s.name, s.body])).toEqual([
      ['set_chat_pinned', { target_org: 'o', target_agent: 'a1', pin: true }],
      ['set_chat_unread', { target_org: 'o', target_agent: null, mark: true }],
      ['set_chat_muted', { target_org: 'o', target_agent: 'a1', mute_for: 'week' }],
      ['set_chat_muted', { target_org: 'o', target_agent: null, mute_for: null }],
    ]);
  });

  it('keeps a chat\'s silence apart from the push switches', async () => {
    const { client } = fakeClient({
      push_preferences: () => null,
      push_mutes: () => [
        { org_id: 'o', agent_id: 'a1', kind: 'reply', until: null },
        { org_id: 'o', agent_id: 'a1', kind: 'chat', until: later },
        { org_id: 'o', agent_id: null, kind: 'chat', until: ended },
      ],
      push_follows: () => [{ org_id: 'o', agent_id: 'a1', follows: true }],
      program_bells: () => [{ program_id: 'p1' }],
    });
    const s = await getPushSettings(client);
    expect(s.mutes).toEqual([{ orgId: 'o', agentId: 'a1', kind: 'reply' }]);
    expect(s.chatMutes).toEqual([{ orgId: 'o', agentId: 'a1', until: later }]);
    expect(s.programBells).toEqual(['p1']);
    expect(s.follows).toEqual([{ orgId: 'o', agentId: 'a1', on: true }]);
  });

  it('says the fourth pin in Spanish, as WhatsApp does', () => {
    expect(describeError({ code: '54000', message: 'three pinned chats at most' })).toEqual({ kind: 'limit', text: 'Solo puedes fijar 3 chats.', retry: false });
  });

  it('reads one chat\'s marks and counts pins only on agents still listed', () => {
    const marks = [
      { agentId: 'a1', pinnedAt: 'x', unread: false, muted: null },
      { agentId: 'gone', pinnedAt: 'y', unread: false, muted: null },
    ];
    expect(markOf(marks, 'a1').pinnedAt).toBe('x');
    expect(markOf(marks, null)).toEqual({ agentId: null, pinnedAt: null, unread: false, muted: null });
    expect(pinnedCount(marks, ['a1', 'a2'])).toBe(1);
    expect(muteHolds({ until: null })).toBe(true);
    expect(muteHolds({ until: ended })).toBe(false);
  });
});
