// Each agent's collections against a real Postgres, skipped unless one is given; CI's database lane
// gives one (`pnpm test:db` against the local Supabase). collections.test.ts drives a fake of this
// store; this checks the tables keep what that fake assumes: a projection keeps a move made meanwhile
// and drops the rows the file no longer has; a mark or a clear names the move's time, so one made again
// is left alone; and a person moves, undoes and sees items through the app's services.

import { randomUUID } from 'node:crypto';
import { listCollections, moveCollectionItem } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CollectionProjection } from '../src/collections';
import { supabaseRecordStore } from '../src/recordStore';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('collections, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const email = `collections-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  const content = (title: string) => ({ title, detail: null, tags: [], figure: null, link: null, data: { provincia: 'Madrid' }, moved: null });
  const projection = (items: Array<[string, string]>, more: Partial<CollectionProjection> = {}): CollectionProjection => ({
    orgId,
    agentId,
    name: 'organizadores',
    title: 'Organizadores',
    explanation: 'Quien organiza torneos.',
    stages: [
      { id: 'identificado', name: 'Identificado', explanation: null },
      { id: 'contactado', name: 'Contactado', explanation: null },
      { id: 'activo', name: 'Activo', explanation: null },
    ],
    filters: ['provincia'],
    skipped: [],
    sha: `sha-${items.map(([i, s]) => `${i}:${s}`).join('-')}`,
    items: items.map(([id, stage], position) => ({ itemId: id, position, stage, content: content(id.toUpperCase()) })),
    ...more,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `co-${orgId.slice(0, 8)}`, name: 'Colecciones' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Comercial', ghost: 'base', department: 'marketing', slug: 'comercial' }),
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

  it('projects a collection, keeps a move made meanwhile, marks and clears only the move written', async () => {
    const store = supabaseRecordStore(admin);
    await store.setCollection(projection([['a', 'identificado'], ['b', 'identificado'], ['c', 'contactado']]));
    expect(await store.collections(orgId)).toMatchObject([{ agentId, name: 'organizadores', moves: [] }]);

    // What a person sees on the desk: the collection with every item in order, where its file puts it.
    const [col] = await listCollections(person, agentId);
    expect(col).toMatchObject({ title: 'Organizadores', filters: ['provincia'] });
    expect(col!.items.map((i) => [i.itemId, i.stage])).toEqual([
      ['a', 'identificado'],
      ['b', 'identificado'],
      ['c', 'contactado'],
    ]);
    const b = col!.items[1]!;

    const moved = await moveCollectionItem(person, b.id, 'activo');
    expect(moved).toMatchObject({ stage: 'activo', move: { from: 'identificado', to: 'activo', byName: 'Ana', writtenBack: false } });
    const [stored] = await store.collections(orgId);
    expect(stored!.moves).toEqual([{ rowId: b.id, itemId: 'b', from: 'identificado', to: 'activo', byName: 'Ana', at: expect.any(String), writtenBack: false }]);

    // The agent changes its file: c is gone, d is new, b's move stays and still shows.
    await store.setCollection(projection([['d', 'activo'], ['a', 'identificado'], ['b', 'identificado']]));
    expect((await listCollections(person, agentId))[0]!.items.map((i) => [i.itemId, i.stage])).toEqual([
      ['d', 'activo'],
      ['a', 'identificado'],
      ['b', 'activo'],
    ]);

    // A move made again while the sync wrote another (another time): it now starts from what the file has, and the collection is read again.
    const at = stored!.moves[0]!.at;
    await store.markCollectionWrittenBack([{ rowId: b.id, at: '2020-01-01T00:00:00Z', stage: 'contactado' }]);
    expect((await store.collections(orgId))[0]!).toMatchObject({ sha: '', moves: [{ from: 'contactado', to: 'activo', writtenBack: false }] });
    // The move written is marked.
    await store.markCollectionWrittenBack([{ rowId: b.id, at, stage: 'activo' }]);
    expect((await store.collections(orgId))[0]!.moves[0]!.writtenBack).toBe(true);
    await store.clearCollectionMoves([{ rowId: b.id, at: '2020-01-01T00:00:00Z' }]);
    expect((await store.collections(orgId))[0]!.moves).toHaveLength(1);
    await store.setCollection(projection([['d', 'activo'], ['a', 'identificado'], ['b', 'activo']]));
    await store.clearCollectionMoves([{ rowId: b.id, at }]);
    expect((await store.collections(orgId))[0]!.moves).toEqual([]);
    expect((await listCollections(person, agentId))[0]!.items[2]).toMatchObject({ itemId: 'b', stage: 'activo', move: null });
  });

  it('undoes a move by moving it back, and refuses a stage the collection lacks', async () => {
    const a = (await listCollections(person, agentId))[0]!.items[1]!;
    expect((await moveCollectionItem(person, a.id, 'contactado')).move).toMatchObject({ from: 'identificado', to: 'contactado' });
    expect(await moveCollectionItem(person, a.id, 'identificado')).toMatchObject({ stage: 'identificado', move: null });
    await expect(moveCollectionItem(person, a.id, 'cerrado')).rejects.toMatchObject({ message: "not one of the collection's stages" });

    // Taken back while the sync wrote it: the file has it now, so it becomes a move back.
    const sent = await moveCollectionItem(person, a.id, 'activo');
    await moveCollectionItem(person, a.id, 'identificado');
    await supabaseRecordStore(admin).markCollectionWrittenBack([{ rowId: a.id, at: sent.move!.at, stage: 'activo' }]);
    expect((await listCollections(person, agentId))[0]!.items[1]).toMatchObject({ stage: 'identificado', move: { from: 'activo', to: 'identificado', byName: null, writtenBack: false } });
  });

  it('keeps the items of a collection whose file can’t be read, and drops it with its file', async () => {
    const store = supabaseRecordStore(admin);
    const [stored] = await store.collections(orgId);
    await store.failCollection(stored!.id, 'sha-bad', 'no es YAML válido');
    expect((await listCollections(person, agentId))[0]!.items).toHaveLength(3);
    await store.removeCollection(stored!.id);
    expect(await store.collections(orgId)).toEqual([]);
    expect(await listCollections(person, agentId)).toEqual([]);
  });
});
