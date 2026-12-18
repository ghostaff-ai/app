// Generated images against a real Postgres, skipped unless one is given; CI's database lane gives one (`pnpm test:db`
// against the local Supabase). images.test.ts drives a fake of this store; this checks the tables keep what it
// assumes: an owner names the project and the cap through the app's service, a claim takes a place until the cap
// and a failed one frees it, a finished one keeps where it is stored, and the picture lands in the chat as the
// agent's message. CI's database lane runs no storage, so the bucket alone is a recording stand-in that refuses a
// second upload to one path, as the bucket does without upsert. It makes its own organisation, agent and person,
// and removes them after.

import { randomUUID } from 'node:crypto';
import { getImageSettings, setImageSettings } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChatAgent } from '../src/chat';
import { FILES_BUCKET } from '../src/files';
import { generate, googleImageMaker, supabaseImageStore } from '../src/images';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

// The smallest PNG: one transparent pixel.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe.skipIf(!url || !key)('images, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const threadId = randomUUID();
  const email = `images-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';
  const agent: ChatAgent = { id: agentId, orgId, name: 'Productor', ghost: 'base', department: 'marketing' };
  const maker = googleImageMaker(async () => ({ status: 200, data: {} }), 'tok', 'ordago-agents');

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `im-${orgId.slice(0, 8)}`, name: 'Imágenes' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Productor', ghost: 'base', department: 'marketing' }),
      await admin.from('threads').insert({ id: threadId, org_id: orgId, agent_id: agentId, kind: 'agent', title: 'Productor' }),
    ]) {
      if (r.error) throw r.error;
    }
    const signer = createClient(url!, key!, { auth: { persistSession: false } });
    const session = await signer.auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    person = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('an owner names the project and the cap through the service; the engine reads them', async () => {
    const store = supabaseImageStore(admin, async () => null);
    expect(await store.settings(orgId)).toEqual({ project: null, dailyCap: 20 });
    await setImageSettings(person, orgId, { project: 'ordago-agents', dailyCap: 2 });
    expect(await getImageSettings(person, orgId)).toEqual({ project: 'ordago-agents', dailyCap: 2 });
    expect(await store.settings(orgId)).toEqual({ project: 'ordago-agents', dailyCap: 2 });
    await expect(setImageSettings(person, orgId, { project: 'Not A Project', dailyCap: 2 })).rejects.toMatchObject({ code: '22023' });
  });

  it('claims up to the cap, a failed one frees its place, and a done one keeps where it is', async () => {
    const store = supabaseImageStore(admin, async () => null);
    const first = await store.claim(orgId, agentId, maker, 'Portada uno');
    const second = await store.claim(orgId, agentId, maker, 'Portada dos');
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(await store.claim(orgId, agentId, maker, 'Portada tres')).toBeNull();
    await store.finish(second!, 'failed');
    await store.finish(first!, { storedAt: 'documents/a.png' });
    const third = await store.claim(orgId, agentId, maker, 'Portada tres');
    expect(third).toBeTruthy();
    const { data } = await admin.from('image_generations').select('id, maker, model, prompt, state, stored_at, finished_at').eq('org_id', orgId).order('created_at');
    expect(data).toEqual([
      expect.objectContaining({ id: first, maker: 'google', model: 'gemini-2.5-flash-image', prompt: 'Portada uno', state: 'done', stored_at: 'documents/a.png', finished_at: expect.any(String) }),
      expect.objectContaining({ id: second, state: 'failed', stored_at: null }),
      expect.objectContaining({ id: third, state: 'claimed' }),
    ]);
    // Free the day again for the next test.
    await admin.from('image_generations').delete().eq('org_id', orgId);
  });

  it('a generated picture lands in the chat as the agent’s, with its file in the bucket, and its provenance points at it', async () => {
    const bucket = new Map<string, { bucket: string; bytes: Uint8Array; contentType: string }>();
    const storage = {
      from: (name: string) => ({
        async upload(path: string, bytes: Uint8Array, o: { contentType: string; upsert: boolean }) {
          if (bucket.has(path) && !o.upsert) return { data: null, error: new Error('The resource already exists') };
          bucket.set(path, { bucket: name, bytes, contentType: o.contentType });
          return { data: { path }, error: null };
        },
        async remove(paths: string[]) {
          for (const p of paths) bucket.delete(p);
          return { data: [], error: null };
        },
      }),
    };
    const withBucket = Object.assign(Object.create(admin) as SupabaseClient, { storage });
    const store = supabaseImageStore(withBucket, async () => null);
    const image = await generate(
      {
        store,
        cloudToken: async () => 'tok',
        call: async () => ({ status: 200, data: { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }] } }] } }),
      },
      agent,
      { prompt: 'Una portada', aspect: '1:1', title: 'Portada La Mesa' },
      (made) => store.post(agent, threadId, made, 'Portada La Mesa'),
    );
    expect(Buffer.from(image.bytes)).toEqual(PNG);
    const { data: msgs } = await admin.from('messages').select('author_kind, author_agent, state, parts').eq('thread_id', threadId);
    expect(msgs).toHaveLength(1);
    const part = (msgs![0]!.parts as { type: string; path: string; mediaType: string; name: string; width: number; height: number }[])[0]!;
    expect(msgs![0]).toMatchObject({ author_kind: 'agent', author_agent: agentId, state: 'done' });
    expect(part).toMatchObject({ type: 'document', mediaType: 'image/png', name: 'Portada La Mesa.png', width: 1, height: 1 });
    expect(part.path.startsWith(`${orgId}/${threadId}/`)).toBe(true);
    expect(bucket.get(part.path)).toMatchObject({ bucket: FILES_BUCKET, contentType: 'image/png' });
    expect(Buffer.from(bucket.get(part.path)!.bytes)).toEqual(PNG);
    const { data: rows } = await admin.from('image_generations').select('state, stored_at').eq('org_id', orgId);
    expect(rows).toEqual([{ state: 'done', stored_at: `${FILES_BUCKET}/${part.path}` }]);
  });
});
