// People's answers and read keys against a real Postgres (answers.ts, 20261212700000_answers_record.sql),
// skipped unless one is given; CI's database lane gives one (`pnpm test:db`). An owner answers a tray
// item and a decision and makes a key, as in the app; the engine's store reads with it, within its scope.
// It makes its own organisations, agent and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { answerDecision, answerTrayItem, createAnswerKey, revokeAnswerKey, unanswerTrayItem } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { keyHash, readAnswers, supabaseAnswersStore } from '../src/answers';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('answers and read keys, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const otherOrg = randomUUID();
  const agentId = randomUUID();
  const trayId = randomUUID();
  const itemId = randomUUID();
  const decisionId = randomUUID();
  const email = `answers-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert([
        { id: orgId, slug: `an-${orgId.slice(0, 8)}`, name: 'Respuestas' },
        { id: otherOrg, slug: `an-${otherOrg.slice(0, 8)}`, name: 'Otra' },
      ]),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Redes', ghost: 'base', department: 'marketing', slug: 'redes' }),
      await admin.from('trays').insert({
        id: trayId, org_id: orgId, agent_id: agentId, name: 'piezas', title: 'Piezas', sha: 's',
        actions: [{ id: 'sale', label: 'Que salga' }, { id: 'no-sale', label: 'Que no salga' }],
      }),
      await admin.from('tray_items').insert({ id: itemId, org_id: orgId, tray_id: trayId, agent_id: agentId, item_id: 'reel-1', position: 0, content: { title: 'Reel' } }),
      await admin.from('decisions').insert({
        id: decisionId, org_id: orgId, agent_id: agentId, record_id: 'viral', source_path: 'por-decidir/viral.yaml', area: 'redes', kind: 'pieza',
        question: '¿Sale?', context: 'ctx', proposed_by: 'redes', created_on: '2026-12-12',
      }),
    ]) {
      if (r.error) throw r.error;
    }
    const signer = createClient(url!, key!, { auth: { persistSession: false } });
    const session = await signer.auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    person = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().in('id', [orgId, otherOrg]);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('keeps an answer, reads it with a key within its scope, and stops at a revoked key', async () => {
    const store = supabaseAnswersStore(admin);
    await answerTrayItem(person, itemId, 'no-sale', 'Flojo');
    await unanswerTrayItem(person, itemId);
    await answerTrayItem(person, itemId, 'sale');
    await answerDecision(person, { decisionId, answer: 'ok' });

    const trayKey = await createAnswerKey(person, orgId, 'Publicador', [{ kind: 'tray', agentId, tray: 'piezas' }]);
    const row = await store.keyByHash(keyHash(trayKey));
    expect(row).toMatchObject({ orgId, scope: [`tray:${agentId}/piezas`] });

    const all = await store.answers(orgId, row!.scope, { limit: 500 });
    expect(all.map((a) => [a.source, a.item, a.action, a.undone_at === null])).toEqual([
      ['tray', 'reel-1', 'sale', true],
      ['tray', 'reel-1', 'no-sale', false],
    ]);
    const later = await store.answers(orgId, row!.scope, { limit: 500, since: all[0]!.answered_at, item: 'reel-1', agentId, tray: 'piezas' });
    expect(later).toEqual([]);
    const earlier = await store.answers(orgId, row!.scope, { limit: 500, since: new Date(Date.parse(all[1]!.answered_at) - 1000).toISOString() });
    expect(earlier).toHaveLength(2);
    expect(await store.answers(otherOrg, row!.scope, { limit: 500 })).toEqual([]);
    expect(await store.agentOf(orgId, 'redes')).toBe(agentId);
    expect(await store.agentOf(otherOrg, 'redes')).toBeNull();

    const decisionKey = await createAnswerKey(person, orgId, 'Decisiones', [{ kind: 'decisions' }]);
    const decisions = await store.answers(orgId, (await store.keyByHash(keyHash(decisionKey)))!.scope, { limit: 500 });
    expect(decisions.map((a) => [a.source, a.record_id, a.answer])).toEqual([['decision', 'viral', 'ok']]);

    // Paging from a cursor: oldest change first, the limit after, the database's microseconds kept, so asking
    // again from the last row skips nothing and repeats nothing.
    const read = (params: Record<string, string>) => readAnswers({ store }, `Bearer ${trayKey}`, params);
    const first = await read({ since: '2000-01-01T00:00:00Z', limit: '1' });
    expect(first.answers.map((a) => a.action)).toEqual(['no-sale']);
    expect(first.answers[0]!.changed_at).toBe(first.answers[0]!.undone_at);
    const second = await read({ since: first.answers[0]!.changed_at, limit: '1' });
    expect(second.answers.map((a) => a.action)).toEqual(['sale']);
    // With its microseconds cut, the last row would come back here on every call.
    expect((await read({ since: second.answers[0]!.changed_at })).answers).toEqual([]);
    await expect(read({ agent: 'otro' })).rejects.toMatchObject({ status: 403, code: 'out_of_scope' });
    await expect(read({ agent: 'redes', tray: 'otra' })).rejects.toMatchObject({ status: 403, code: 'out_of_scope' });
    expect((await read({ agent: 'redes', tray: 'piezas', item: 'nadie' })).answers).toEqual([]);

    await store.touch(row!.id);
    await revokeAnswerKey(person, row!.id);
    expect(await store.keyByHash(keyHash(trayKey))).toBeNull();
  });
});
