import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { SEARCH_PAGE, searchMessages } from '../src/services';

const row = (n: number) => ({ id: `m${n}`, thread_id: 't1', author_kind: 'person', author_user: 'u', author_agent: null, author_name: 'Ana', parts: [{ type: 'text', text: `feria ${n}` }], state: 'done', steps: [], created_at: `2026-12-01T10:00:${String(60 - n).padStart(2, '0')}.000001+00:00` });

function answering(status: number, body: unknown) {
  const calls: { path: string; body: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, client: createClient('http://supabase.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } }) };
}

describe('searching a whole chat', () => {
  it('asks the database for a page, and says where the next begins', async () => {
    const { client, calls } = answering(200, Array.from({ length: SEARCH_PAGE }, (_, i) => row(i + 1)));
    const { found, next } = await searchMessages(client, 't1', 'feria', { createdAt: '2026-12-02T10:00:00Z', id: null });
    expect(calls).toEqual([{ path: '/rest/v1/rpc/search_messages', body: { target_thread: 't1', query: 'feria', before_at: '2026-12-02T10:00:00Z', before_id: null, max_found: SEARCH_PAGE } }]);
    expect(found[0]).toMatchObject({ id: 'm1', threadId: 't1', authorName: 'Ana' });
    // The instant as the database wrote it, to the microsecond: rounded, the next page would miss or repeat one.
    expect(next).toEqual({ createdAt: '2026-12-01T10:00:30.000001+00:00', id: 'm30' });
  });

  it('has no next page after one that came short', async () => {
    const { client } = answering(200, [row(1)]);
    expect((await searchMessages(client, 't1', 'feria')).next).toBeNull();
  });

  it('throws what the database says', async () => {
    const { client } = answering(500, { message: 'canceling statement due to statement timeout', code: '57014' });
    await expect(searchMessages(client, 't1', 'feria')).rejects.toMatchObject({ code: '57014' });
  });
});
