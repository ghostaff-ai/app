// What a phone sends again is stored once, against a real Postgres; skipped unless one is given, CI's database lane
// gives one (`pnpm test:db`). Words go as the person through send_message, files through the engine's store. That lane
// runs no Storage, so the bucket alone is a stand-in, which refuses a path it has unless told to write over it, as the
// real one does. It makes its own organisation, agent and people, and removes them after.

import { randomUUID } from 'node:crypto';
import { DatabaseCallError, sendWords } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChatDeps } from '../src/chat';
import { supabaseChatStore } from '../src/chatStore';
import { sendFile, sendFileToAgent, supabaseFileStore } from '../src/files';
import { asPersonFactory } from '../src/settings';
import { NoteLimiter } from '../src/transcribe';
import { accessToken } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('sent again, stored once, on Postgres', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const users: string[] = [];
  let general = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const emails = ['ana', 'bea'].map((n) => `${n}-${orgId}@example.test`);
    for (const email of emails) {
      const { data, error } = await admin.auth.admin.createUser({ email, password: `pw-${randomUUID()}`, email_confirm: true });
      if (error) throw error;
      users.push(data.user.id);
    }
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `so-${orgId.slice(0, 8)}`, name: 'Envíos' }),
      await admin.from('memberships').insert(users.map((user_id, i) => ({ org_id: orgId, user_id, role: 'owner', display_name: ['Ana', 'Bea'][i] }))),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Redes', ghost: 'base', department: 'marketing', slug: 'redes' }),
    ]) {
      if (r.error) throw r.error;
    }
    const { data, error } = await admin.from('threads').select('id').eq('org_id', orgId).eq('kind', 'general').single();
    if (error) throw error;
    general = data.id as string;
    ana = asPersonFactory(url!, key!)(await accessToken(url!, key!, emails[0]!));
  });

  afterAll(async () => {
    if (!admin) return;
    await admin.from('organizations').delete().eq('id', orgId);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  const deps = () => {
    const kept = new Map<string, Uint8Array<ArrayBuffer>>();
    const bucket = {
      upload: async (path: string, bytes: Uint8Array<ArrayBuffer>, o: { upsert: boolean }) => {
        if (kept.has(path) && !o.upsert) return { data: null, error: new Error('The resource already exists') };
        kept.set(path, bytes);
        return { data: { path }, error: null };
      },
      download: async (path: string) => (kept.has(path) ? { data: new Blob([kept.get(path)!]), error: null } : { data: null, error: new Error('Object not found') }),
      remove: async (paths: string[]) => (paths.forEach((p) => kept.delete(p)), { data: [], error: null }),
    };
    const withBucket = Object.assign(Object.create(admin) as SupabaseClient, { storage: { from: () => bucket } });
    return { chat: { chat: supabaseChatStore(admin) } as ChatDeps, files: supabaseFileStore(withBucket), limiter: new NoteLimiter({ max: 60 }) };
  };
  const file = (id: string, text = 'hola') => {
    const bytes = new TextEncoder().encode(text);
    return { id, contentType: 'text/plain', contentLength: String(bytes.byteLength), body: new Blob([bytes]).stream() as ReadableStream<Uint8Array>, name: 'Nota número 1.txt', caption: 'Mira' };
  };
  const count = async (id: string) => (await admin.from('messages').select('id', { count: 'exact', head: true }).eq('id', id)).count;

  it('keeps one message of the same words sent many times at once, and opens the agent’s chat once', async () => {
    const id = randomUUID();
    const sent = await Promise.all(Array.from({ length: 6 }, () => sendWords(ana, { id, body: 'Hola', to: { agentId }, sender: users[0]! })));
    expect(new Set(sent.map((m) => m.id))).toEqual(new Set([id]));
    expect(await count(id)).toBe(1);
    const { data } = await admin.from('threads').select('id').eq('agent_id', agentId).eq('kind', 'agent');
    expect(data).toEqual([{ id: sent[0]!.threadId }]);
  });

  it('refuses words of somebody else’s, with the code the app waits on', async () => {
    const id = randomUUID();
    const err = await sendWords(ana, { id, body: 'De Bea', to: { threadId: general }, sender: users[1]! }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DatabaseCallError);
    expect(err).toMatchObject({ code: '28000', status: 403 });
    expect(await count(id)).toBe(0);
  });

  it('keeps one message and one file of the same file sent many times at once', async () => {
    const id = randomUUID();
    const d = deps();
    const sent = await Promise.all(Array.from({ length: 4 }, () => sendFile(d, users[0]!, general, file(id))));
    expect(new Set(sent.map((s) => s.message.id))).toEqual(new Set([id]));
    expect(await count(id)).toBe(1);
    const path = `${orgId}/${general}/${id}/Nota-numero-1.txt`;
    expect(sent[0]!.message.parts).toEqual([
      { type: 'document', path, mediaType: 'text/plain', name: 'Nota número 1.txt', size: 4 },
      { type: 'text', text: 'Mira' },
    ]);
    expect(new TextDecoder().decode(await d.files.get(path))).toBe('hola');
  });

  it('takes a file up where an earlier try left it: its bytes there, its message not', async () => {
    const id = randomUUID();
    const d = deps();
    await d.files.put(`${orgId}/${general}/${id}/Nota-numero-1.txt`, new TextEncoder().encode('ho'), 'text/plain');
    await sendFile(d, users[0]!, general, file(id));
    expect(new TextDecoder().decode(await d.files.get(`${orgId}/${general}/${id}/Nota-numero-1.txt`))).toBe('hola');
  });

  it('gives nobody else’s message for its id', async () => {
    const id = randomUUID();
    const d = deps();
    await sendFileToAgent(d, users[0]!, agentId, file(id));
    await expect(sendFileToAgent(d, users[1]!, agentId, file(id, 'otra'))).rejects.toMatchObject({ code: 'id_taken' });
    expect((await d.files.message(id))?.authorUserId).toBe(users[0]);
  });
});
