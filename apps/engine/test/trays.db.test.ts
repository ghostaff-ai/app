// Each agent's trays against a real Postgres, skipped unless one is given; CI's database lane gives
// one (`pnpm test:db` against the local Supabase). trays.test.ts drives a fake of this store; this
// checks the tables keep what that fake assumes: a projection keeps the answers given meanwhile,
// drops the rows the file no longer has waiting, reopens what it is told to, and a person answers,
// takes back and sees what waits through the app's services. It makes its own organisation, agent
// and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { answerTrayItem, countTrayItems, listTrays, unanswerTrayItem } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseRecordStore } from '../src/recordStore';
import { asPersonFactory } from '../src/settings';
import type { TrayProjection } from '../src/trays';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('trays, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const email = `trays-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  const content = (title: string) => ({ title, detail: null, text: null, link: null, tags: [] });
  const projection = (items: string[], more: Partial<TrayProjection> = {}): TrayProjection => ({
    orgId,
    agentId,
    name: 'radar',
    title: 'Radar',
    explanation: 'Organizadores que encontré.',
    actions: [
      { id: 'embudo', label: 'Al embudo' },
      { id: 'descartar', label: 'Descartar' },
    ],
    skipped: [],
    sha: `sha-${items.join('-')}`,
    perPerson: false,
    items: items.map((id, position) => ({ itemId: id, position, content: content(id.toUpperCase()) })),
    reopen: [],
    reopenPerPerson: [],
    ...more,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `tr-${orgId.slice(0, 8)}`, name: 'Bandejas' }),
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

  it('projects a tray, keeps an answer given meanwhile, writes it back, and reopens what it is told', async () => {
    const store = supabaseRecordStore(admin);
    await store.setTray(projection(['a', 'b', 'c']));
    const [stored] = await store.trays(orgId);
    expect(stored).toMatchObject({ agentId, name: 'radar', sha: 'sha-a-b-c', answers: [] });

    // What a person sees: the tray with its items in order, of an agent she may talk to.
    const [tray] = await listTrays(person, orgId);
    expect(tray).toMatchObject({ title: 'Radar', explanation: 'Organizadores que encontré.', agent: { name: 'Comercial', ghost: 'base' } });
    expect(tray!.actions.map((a) => a.id)).toEqual(['embudo', 'descartar']);
    expect(tray!.items.map((i) => i.itemId)).toEqual(['a', 'b', 'c']);
    const b = tray!.items[1]!;

    const answered = await answerTrayItem(person, b.id, 'embudo', ' Llámale ');
    expect(answered.answer).toMatchObject({ action: 'embudo', note: 'Llámale', byName: 'Ana', writtenBack: false });
    expect((await listTrays(person, orgId))[0]!.items.map((i) => i.itemId)).toEqual(['a', 'c']);
    expect(await countTrayItems(person, orgId)).toBe(2);
    expect((await store.trays(orgId))[0]!.answers).toEqual([
      { rowId: b.id, itemId: 'b', action: 'embudo', note: 'Llámale', byName: 'Ana', byId: userId, at: expect.any(String), writtenBack: false, perPerson: false },
    ]);

    // The agent changes its file: c is gone, d is new, b's answer stays.
    await store.setTray(projection(['d', 'a', 'b']));
    const { data: rows } = await admin.from('tray_items').select('item_id, position, answer, content').eq('agent_id', agentId).order('position');
    expect(rows).toEqual([
      { item_id: 'd', position: 0, answer: null, content: content('D') },
      { item_id: 'a', position: 1, answer: null, content: content('A') },
      { item_id: 'b', position: 2, answer: 'embudo', content: content('B') },
    ]);
    expect((await store.trays(orgId))[0]!.sha).toBe('sha-d-a-b');

    // Written back: it can no longer be taken back.
    // Only the answer written is marked: one with another time (given again meanwhile) stays pending.
    const at = (await store.trays(orgId))[0]!.answers[0]!.at;
    await store.markTrayWrittenBack([
      { rowId: b.id, at: '2020-01-01T00:00:00Z', perPerson: false },
      { rowId: (await listTrays(person, orgId))[0]!.items[0]!.id, at, perPerson: false },
    ]);
    expect((await store.trays(orgId))[0]!.answers[0]!.writtenBack).toBe(false);
    await store.markTrayWrittenBack([{ rowId: b.id, at, perPerson: false }]);
    expect((await store.trays(orgId))[0]!.answers[0]!.writtenBack).toBe(true);
    await expect(unanswerTrayItem(person, b.id)).rejects.toMatchObject({ message: 'the agent already has the answer' });

    // The agent took it and asks again: it waits again, with no answer.
    await store.setTray(projection(['d', 'a', 'b'], { sha: 'sha-again', reopen: ['b'] }));
    expect((await store.trays(orgId))[0]!.answers).toEqual([]);
    expect((await listTrays(person, orgId))[0]!.items.map((i) => i.itemId)).toEqual(['d', 'a', 'b']);
  });

  it('takes an answer back while the agent doesn’t have it', async () => {
    const [tray] = await listTrays(person, orgId);
    const d = tray!.items[0]!;
    await answerTrayItem(person, d.id, 'descartar');
    expect((await unanswerTrayItem(person, d.id)).answer).toBeNull();
    await expect(answerTrayItem(person, d.id, 'archivar')).rejects.toMatchObject({ message: "not one of the tray's actions" });
  });

  it('keeps the items of a tray whose file can’t be read, and drops the tray with its file', async () => {
    const store = supabaseRecordStore(admin);
    const [stored] = await store.trays(orgId);
    await store.failTray(stored!.id, 'sha-bad', 'no es YAML válido');
    const { data } = await admin.from('trays').select('sha, error').eq('id', stored!.id).single();
    expect(data).toEqual({ sha: 'sha-bad', error: 'no es YAML válido' });
    expect((await listTrays(person, orgId))[0]!.items).toHaveLength(3);

    await store.removeTray(stored!.id);
    expect(await store.trays(orgId)).toEqual([]);
    const { count } = await admin.from('tray_items').select('id', { count: 'exact', head: true }).eq('agent_id', agentId);
    expect(count).toBe(0);
    expect(await listTrays(person, orgId)).toEqual([]);
  });
});

// A tray where each person answers for themselves (docs/plans/ready/tray-answers-per-person.md): the store
// reads each person's answer as its own row, marks each written back in its own table, and deletes the rows
// the sync asks again or drops, as trays.test.ts's fake assumes.
describe.skipIf(!url || !key)('a tray where each person answers, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const people: Array<{ id: string; name: string; client: SupabaseClient }> = [];

  const projection = (more: Partial<TrayProjection> = {}): TrayProjection => ({
    orgId,
    agentId,
    name: 'novedades',
    title: 'Novedades',
    explanation: null,
    actions: [
      { id: 'visto', label: 'Visto' },
      { id: 'comentar', label: 'Comentar' },
    ],
    skipped: [],
    sha: 'sha-1',
    perPerson: true,
    items: ['p1', 'p2'].map((id, position) => ({ itemId: id, position, content: { title: id, detail: null, text: null, link: null, tags: [] } })),
    reopen: [],
    reopenPerPerson: [],
    ...more,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `tp-${orgId.slice(0, 8)}`, name: 'Cada uno' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Producto', ghost: 'base', department: 'marketing', slug: 'producto' }),
    ]) {
      if (r.error) throw r.error;
    }
    for (const name of ['Ana', 'Álvaro']) {
      const email = `trays-pp-${randomUUID()}@example.test`;
      const password = `pw-${randomUUID()}`;
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      const m = await admin.from('memberships').insert({ org_id: orgId, user_id: data.user.id, role: 'owner', display_name: name });
      if (m.error) throw m.error;
      const signer = createClient(url!, key!, { auth: { persistSession: false } });
      const session = await signer.auth.signInWithPassword({ email, password });
      if (session.error) throw session.error;
      people.push({ id: data.user.id, name, client: asPersonFactory(url!, key!)(session.data.session.access_token) });
    }
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    for (const p of people) await admin.auth.admin.deleteUser(p.id);
  });

  it('reads each person’s answer as a row, marks each written back, and deletes the rows asked again', async () => {
    const store = supabaseRecordStore(admin);
    await store.setTray(projection());
    const { data: tray } = await admin.from('trays').select('each_person').eq('agent_id', agentId).single();
    expect(tray).toEqual({ each_person: true });
    const { data: items } = await admin.from('tray_items').select('id, item_id').eq('agent_id', agentId).order('position');
    const p1 = items!.find((i) => i.item_id === 'p1')!.id as string;

    const [ana, alvaro] = people;
    await answerTrayItem(ana!.client, p1, 'visto');
    await answerTrayItem(alvaro!.client, p1, 'comentar', 'Bien');
    const answers = (await store.trays(orgId))[0]!.answers.sort((x, y) => x.at.localeCompare(y.at));
    expect(answers).toEqual([
      { rowId: expect.any(String), itemId: 'p1', action: 'visto', note: null, byName: 'Ana', byId: ana!.id, at: expect.any(String), writtenBack: false, perPerson: true },
      { rowId: expect.any(String), itemId: 'p1', action: 'comentar', note: 'Bien', byName: 'Álvaro', byId: alvaro!.id, at: expect.any(String), writtenBack: false, perPerson: true },
    ]);
    // The item's own answer stays empty.
    const { data: item } = await admin.from('tray_items').select('answer').eq('id', p1).single();
    expect(item).toEqual({ answer: null });

    // Each row marked in its own table, only with the time it was written with.
    await store.markTrayWrittenBack([{ rowId: answers[0]!.rowId, at: '2020-01-01T00:00:00Z', perPerson: true }]);
    expect((await store.trays(orgId))[0]!.answers.every((x) => !x.writtenBack)).toBe(true);
    await store.markTrayWrittenBack(answers.map((x) => ({ rowId: x.rowId, at: x.at, perPerson: true })));
    expect((await store.trays(orgId))[0]!.answers.every((x) => x.writtenBack)).toBe(true);
    await expect(unanswerTrayItem(ana!.client, p1)).rejects.toMatchObject({ message: 'the agent already has the answer' });

    // The agent took Ana's out of respuestas: hers goes, Álvaro's stays.
    await store.setTray(projection({ sha: 'sha-2', reopenPerPerson: [{ itemId: 'p1', byId: ana!.id }] }));
    expect((await store.trays(orgId))[0]!.answers.map((x) => x.byName)).toEqual(['Álvaro']);
    await answerTrayItem(ana!.client, p1, 'visto');

    // The tray stops asking each person: every row goes, and it is an ordinary tray again.
    await store.setTray(projection({ sha: 'sha-3', perPerson: false, reopenPerPerson: [{ itemId: 'p1', byId: ana!.id }, { itemId: 'p1', byId: alvaro!.id }] }));
    expect((await store.trays(orgId))[0]!.answers).toEqual([]);
    const { data: after } = await admin.from('trays').select('each_person').eq('agent_id', agentId).single();
    expect(after).toEqual({ each_person: false });
  });

  it('shows each person what waits for them: its count and its items', async () => {
    const store = supabaseRecordStore(admin);
    await store.setTray(
      projection({ name: 'tres', sha: 'sha-tres', items: ['t1', 't2', 't3'].map((id, position) => ({ itemId: id, position, content: { title: id, detail: null, text: null, link: null, tags: [] } })) }),
    );
    const { data: items } = await admin.from('tray_items').select('id, item_id').eq('agent_id', agentId).in('item_id', ['t1', 't2', 't3']);
    const [ana, alvaro] = people;
    const before = [await countTrayItems(ana!.client, orgId), await countTrayItems(alvaro!.client, orgId)];
    for (const i of items!) await answerTrayItem(ana!.client, i.id as string, 'visto');
    await answerTrayItem(alvaro!.client, items![0]!.id as string, 'visto');

    expect([await countTrayItems(ana!.client, orgId), await countTrayItems(alvaro!.client, orgId)]).toEqual([before[0]! - 3, before[1]! - 1]);
    const waiting = async (c: SupabaseClient) => (await listTrays(c, orgId)).find((t) => t.name === 'tres')?.items.map((i) => i.itemId).sort();
    expect(await waiting(ana!.client)).toBeUndefined();
    expect(await waiting(alvaro!.client)).toHaveLength(2);
  });

  it('reads every person’s answer, past the thousand rows a request gives', async () => {
    const store = supabaseRecordStore(admin);
    // 501 items × 2 people: 1002 rows, past the 1000 one request gives (max_rows).
    const ids = Array.from({ length: 501 }, (_, i) => `n${i}`);
    await store.setTray(
      projection({ name: 'muchas', sha: 'sha-many', items: ids.map((id, position) => ({ itemId: id, position, content: { title: id, detail: null, text: null, link: null, tags: [] } })) }),
    );
    const { data: tray } = await admin.from('trays').select('id').eq('agent_id', agentId).eq('name', 'muchas').single();
    const { data: items, error } = await admin.from('tray_items').select('id').eq('tray_id', tray!.id).range(0, 999);
    if (error) throw error;
    expect(items).toHaveLength(501);
    const rows = people.flatMap((p) => items!.map((i) => ({ org_id: orgId, tray_item_id: i.id, agent_id: agentId, answer: 'visto', answered_by: p.id, answered_by_name: p.name })));
    for (let i = 0; i < rows.length; i += 500) {
      const { error: e } = await admin.from('tray_item_answers').insert(rows.slice(i, i + 500));
      if (e) throw e;
    }
    const many = (await store.trays(orgId)).find((t) => t.name === 'muchas')!;
    expect(many.answers).toHaveLength(1002);
    expect(new Set(many.answers.map((x) => x.rowId)).size).toBe(1002);
    expect(many.answers.every((x) => x.perPerson && !x.writtenBack)).toBe(true);
  });
});
