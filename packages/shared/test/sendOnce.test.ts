import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendFileToAgent, sendFileToThread, sendWords } from '../src/services';

// What the app's queue sends: with an id made on the phone and whose it is, so a second try is harmless.

const engine = { url: 'https://engine.test/', token: async () => 'tok' };

const client = (answer: object) => {
  const rpc = vi.fn(() => ({ single: async () => answer }));
  return { rpc, client: { rpc } as unknown as SupabaseClient };
};

describe('sendWords', () => {
  it('says the message’s id, whose it is, where it goes and what it is about', async () => {
    const row = { id: 'm1', thread_id: 't1', author_kind: 'person', author_user: 'u1', author_agent: null, author_name: 'Ana', parts: [], state: 'done', steps: [], created_at: 'x' };
    const { rpc, client: c } = client({ data: row, error: null, status: 200 });
    expect((await sendWords(c, { id: 'm1', body: 'Hola', to: { agentId: 'a1' }, sender: 'u1', decisionId: 'd1' })).id).toBe('m1');
    expect(rpc).toHaveBeenCalledWith('send_message', {
      message_id: 'm1', body: 'Hola', target_thread: null, target_agent: 'a1', sender: 'u1', quoted: null, about_decision: 'd1', about_proposal: null, about_action: null,
    });
  });

  it('says how it failed: the code, and the status, 0 when nothing answered', async () => {
    const lost = client({ data: null, error: { code: '', message: 'TypeError: Network request failed' }, status: 0 });
    await expect(sendWords(lost.client, { id: 'm1', body: 'x', to: { threadId: 't1' }, sender: 'u1' })).rejects.toMatchObject({ code: '', status: 0 });
    const refused = client({ data: null, error: { code: '42501', message: 'you may not write in this thread' }, status: 403 });
    await expect(sendWords(refused.client, { id: 'm1', body: 'x', to: { threadId: 't1' }, sender: 'u1' })).rejects.toMatchObject({ code: '42501', status: 403, message: 'you may not write in this thread' });
  });
});

describe('sendFileToThread and sendFileToAgent', () => {
  afterEach(() => vi.unstubAllGlobals());
  const file = { data: new Blob([]), mediaType: 'image/jpeg', name: 'año.jpg', width: 10, height: 20 };

  it('send the id, whose it is, and the shape', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ message: { id: 'm1' } }), { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    await sendFileToAgent(engine, 'a 1', { ...file, id: 'm1', sender: 'u1', quote: 'q' });
    expect(fetch.mock.calls[0]![0]).toBe('https://engine.test/agents/a%201/files?id=m1&sender=u1&quote=q&width=10&height=20');
    expect(fetch.mock.calls[0]![1].headers).toMatchObject({ 'X-File-Name': 'a%C3%B1o.jpg' });
    await sendFileToThread(engine, 't1', { data: file.data, mediaType: 'text/plain', name: 'a.txt', id: 'm2' });
    expect(fetch.mock.calls[1]![0]).toBe('https://engine.test/threads/t1/files?id=m2');
  });
});
