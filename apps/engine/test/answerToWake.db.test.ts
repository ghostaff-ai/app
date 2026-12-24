// From a person's answer to its agent being due to go on (recordPush.ts, decisionWakes.ts), on Postgres: 30 seconds to
// take it back whichever sync comes meanwhile, then one wake, however many syncs and ticks look for it. Skipped unless
// a Postgres is given; CI's database lane gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { applySync, HAND_OVER_SECONDS, markWrittenBack, planSync } from '@ghostaff/shared/record';
import { answerDecision, unanswerDecision } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseRunWakeStore } from '../src/decisionWakes';
import { answerGiven, type RecordPushDeps } from '../src/recordPush';
import { supabaseRecordStore } from '../src/recordStore';
import { asPersonFactory } from '../src/settings';
import { accessToken } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

const yaml = `area: desarrollo
tipo: publicar
pregunta: ¿Publico la versión?
contexto: Está lista.
propone: releaser
creada: 2026-12-24
recomienda: Publicarla
`;

describe.skipIf(!url || !key)('an answer on its way to its agent, on Postgres', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient;
  let userId = '';
  const org = randomUUID();
  const email = `answer-${org}@example.test`;
  let decision = '';

  /** One sync of the record, which holds the decision still unanswered; how many answers it handed over. */
  const sync = async (now: Date) => {
    const store = supabaseRecordStore(admin);
    const plan = planSync({ orgId: org, files: [{ id: 'publicar', yaml }], existing: await store.decisions(org), agents: await store.agents(org), commit: null, now });
    await applySync(admin, plan, now);
    await markWrittenBack(admin, plan.writeBacks.map((w) => w.rowId), now);
    return plan.writeBacks.length;
  };
  const due = () => supabaseRunWakeStore(admin).due(10, org);

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: org, slug: `aw-${org.slice(0, 8)}`, name: 'Acme', record_host: 'github', record_repo: `acme/${org}`, github_installation: 1 }),
      await admin.from('memberships').insert({ org_id: org, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ org_id: org, name: 'Releaser', slug: 'releaser', ghost: 'finanzas', department: 'finanzas' }),
    ])
      if (r.error) throw r.error;
    ana = asPersonFactory(url!, key!)(await accessToken(url!, key!, email));
    await sync(new Date());
    decision = (await supabaseRecordStore(admin).decisions(org))[0]!.id;
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', org);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('can be taken back after a sync that came at once, and is due when it no longer can, waking once', async () => {
    await answerDecision(ana, { decisionId: decision, answer: 'ok' });
    expect(await sync(new Date())).toBe(0);
    expect(await due()).toEqual([]);
    expect((await unanswerDecision(ana, decision)).answer).toBeNull();

    const { answer } = await answerDecision(ana, { decisionId: decision, answer: 'ok' });
    const queued: { orgId: string; due: Date }[] = [];
    const deps = { store: supabaseRecordStore(admin), reaches: () => true, queue: { enqueueAt: async (orgId: string, at: Date) => void queued.push({ orgId, due: at }) } } as unknown as RecordPushDeps;
    expect(await answerGiven(deps, userId, decision)).toEqual({ queued: true });
    expect(queued.map((q) => [q.orgId, q.due.getTime() - Date.parse(answer!.at)])).toEqual([[org, HAND_OVER_SECONDS * 1000]]);

    // As that moment finds it.
    const { error } = await admin.from('decisions').update({ answered_at: new Date(Date.now() - HAND_OVER_SECONDS * 1000).toISOString() }).eq('id', decision);
    if (error) throw error;
    await expect(unanswerDecision(ana, decision)).rejects.toMatchObject({ message: 'the agent already has the answer' });
    expect(await sync(new Date())).toBe(1);
    expect((await due()).map((d) => d.id)).toEqual([decision]);
    // The queued sync's request and the tick, at the same moment.
    const store = supabaseRunWakeStore(admin);
    const claims = await Promise.all([store.claim([decision]), store.claim([decision]), store.claim([decision])]);
    expect(claims.flat()).toEqual([decision]);
    expect(await due()).toEqual([]);
    // Nothing of theirs is left to hand over.
    expect(await answerGiven(deps, userId, decision)).toEqual({ queued: false });
  });
});
