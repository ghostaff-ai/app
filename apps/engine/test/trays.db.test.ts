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
    items: items.map((id, position) => ({ itemId: id, position, content: content(id.toUpperCase()) })),
    reopen: [],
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
      { rowId: b.id, itemId: 'b', action: 'embudo', note: 'Llámale', byName: 'Ana', at: expect.any(String), writtenBack: false },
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
    await store.markTrayWrittenBack([{ rowId: b.id, at: '2020-01-01T00:00:00Z' }, { rowId: (await listTrays(person, orgId))[0]!.items[0]!.id, at }]);
    expect((await store.trays(orgId))[0]!.answers[0]!.writtenBack).toBe(false);
    await store.markTrayWrittenBack([{ rowId: b.id, at }]);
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
