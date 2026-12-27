// Some agents' words go after 90 days (wordsExpire.ts, 20261227100000_agent_words_expire.sql), against a real Postgres
// and its Storage; skipped unless one is given, as CI's database lane does (`pnpm test:db`). What goes and what stays
// in each table is supabase/tests/database/agent_words_expire.test.sql's; here, that the engine's step does it, files
// included. It makes its own organisation and agents, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expireWords } from '../src/wordsExpire';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;
const DAY = 86_400_000;

describe.skipIf(!url || !key)('an agent whose words expire, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const [agentId, otherId] = [randomUUID(), randomUUID()];
  const [chat, otherChat] = [randomUUID(), randomUUID()];
  const file = (thread: string) => `${orgId}/${thread}/${thread}/captura.pdf`;

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const agent = { org_id: orgId, ghost: 'base', department: 'producto' };
    const said = (thread_id: string, days: number, text: string) => ({
      org_id: orgId, thread_id, author_kind: 'person', author_name: 'Ana', created_at: new Date(Date.now() - days * DAY).toISOString(), parts: [{ type: 'text', text }],
    });
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `we-${orgId.slice(0, 8)}`, name: 'Caduca' }),
      await admin.from('agents').insert([{ ...agent, id: agentId, name: 'Comunidad' }, { ...agent, id: otherId, name: 'Finanzas' }]),
      await admin.from('threads').insert([{ id: chat, org_id: orgId, agent_id: agentId, title: 'x' }, { id: otherChat, org_id: orgId, agent_id: otherId, title: 'x' }]),
      await admin.from('messages').insert([said(chat, 91, 'vieja'), said(chat, 89, 'reciente'), said(otherChat, 91, 'de otro')]),
      await admin.from('agent_runs').insert({ org_id: orgId, agent_id: agentId, origin: 'event', state: 'done', brief: 'vieja', started_at: new Date(Date.now() - 91 * DAY).toISOString() }),
      await admin.storage.from('documents').upload(file(chat), new Uint8Array([1]), { contentType: 'application/pdf' }),
      await admin.storage.from('documents').upload(file(otherChat), new Uint8Array([1]), { contentType: 'application/pdf' }),
    ]) {
      if (r.error) throw r.error;
    }
  });

  afterAll(async () => {
    if (!admin) return;
    await admin.storage.from('documents').remove([file(chat), file(otherChat)]);
    await admin.from('organizations').delete().eq('id', orgId);
  });

  const words = async () => {
    const { data, error } = await admin.from('messages').select('parts').eq('org_id', orgId);
    if (error) throw error;
    return (data as { parts: { text: string }[] }[]).map((m) => m.parts[0]!.text).sort();
  };
  const isThere = async (thread: string) => !(await admin.storage.from('documents').download(file(thread))).error;

  it('is off for everyone unless it is named', async () => {
    expect(await expireWords(admin, [])).toBe(0);
    expect(await words()).toEqual(['de otro', 'reciente', 'vieja']);
  });

  it('deletes its messages and its runs’ words at 90 days, logging counts alone', async () => {
    const lines = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      expect(await expireWords(admin, [agentId])).toBe(2);
      const logged = lines.mock.calls.flat().join('\n');
      expect(logged).toContain('engine.words.expire.finished');
      expect(logged).not.toContain('vieja');
    } finally {
      lines.mockRestore();
    }
    expect(await words()).toEqual(['de otro', 'reciente']);
    const { data: run } = await admin.from('agent_runs').select('brief, state').eq('agent_id', agentId).single();
    expect(run).toEqual({ brief: null, state: 'done' });
    expect(await isThere(chat)).toBe(true);
  });

  it('deletes its chat’s files at 90 days, never another’s', async () => {
    await expireWords(admin, [agentId], new Date(Date.now() + 91 * DAY));
    expect(await words()).toEqual(['de otro']);
    expect(await isThere(chat)).toBe(false);
    expect(await isThere(otherChat)).toBe(true);
  });
});
