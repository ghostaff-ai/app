// What a decision of the weekly review gives an agent (workProposals.ts), kept and read on Postgres: skipped unless one
// is given (`pnpm test:db`). Who may sign and end a rule is agent_mandates.test.sql's.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RULES, supabaseMandateStore } from '../src/workProposals';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('what a yes gives an agent, on Postgres', () => {
  let admin: SupabaseClient;
  let ana = '';
  const org = randomUUID();
  const agent = randomUUID();
  const from = { path: 'agentes/desarrollo/README.md', quote: 'Los avisos llegan repetidos' };
  const ids = [...Object.keys(RULES), 'work', 'answered'].map((what) => ({ what, id: randomUUID() }));
  const idOf = (what: string) => ids.find((x) => x.what === what)!.id;
  const check = (r: { error: unknown }) => {
    if (r.error) throw r.error;
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${org.slice(0, 8)}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    ana = u.data.user.id;
    check(await admin.from('organizations').insert({ id: org, slug: `m${org.slice(0, 8)}`, name: 'Mandatos', runs_between_answers: true }));
    check(await admin.from('agents').insert({ id: agent, org_id: org, name: 'Desarrollo', ghost: 'base', department: 'producto' }));
    const base = { org_id: org, agent_id: agent, area: 'direccion', kind: 'regla', question: '¿?', context: 'c', proposed_by: 'direccion', created_on: '2026-12-28' };
    check(await admin.from('decisions').insert(ids.map((x) => ({ ...base, id: x.id, record_id: `d-${x.id.slice(0, 8)}`, source_path: `por-decidir/d-${x.id.slice(0, 8)}.yaml` }))));
    check(await admin.from('decisions').update({ answer: 'ok', answered_by_name: 'Ana', answered_at: new Date().toISOString(), answer_source: 'record' }).eq('id', idOf('answered')));
  });

  afterAll(async () => {
    check(await admin.from('organizations').delete().eq('id', org));
    if (ana) await admin.auth.admin.deleteUser(ana);
  });

  it('keeps every rule the engine may propose, and a piece of work, but nothing for a decision already answered', async () => {
    const store = supabaseMandateStore(admin);
    for (const rule of Object.keys(RULES) as (keyof typeof RULES)[]) expect(await store.keep({ decisionId: idOf(rule), agentId: agent, rule }), rule).toBe(true);
    expect(await store.keep({ decisionId: idOf('work'), agentId: agent, brief: 'Ordena los avisos', from })).toBe(true);
    expect(await store.keep({ decisionId: idOf('answered'), agentId: agent, rule: 'tests' })).toBe(false);
    const of = await store.of([idOf('work'), idOf('tests'), idOf('answered')]);
    expect(of).toHaveLength(2);
    expect(of).toEqual(expect.arrayContaining([{ decisionId: idOf('work'), agentId: agent, brief: 'Ordena los avisos' }, { decisionId: idOf('tests'), agentId: agent, brief: null }]));
  });

  it('a rule is in force only once signed in the app, and no longer when the answer is taken back', async () => {
    const store = supabaseMandateStore(admin);
    expect(await store.rules(org)).toEqual([]);
    const signed = { org_id: org, agent_id: agent, source: 'decision', decision_id: idOf('tests'), action: 'ok', answer: 'ok', answer_text: 'Añade pruebas.', answered_by: ana, answered_by_name: 'Ana', answered_at: new Date().toISOString() };
    check(await admin.from('answers').insert(signed));
    // The answer and the decision agree, as answer_decision leaves them.
    const yes = { answer: 'ok', answered_by: ana, answered_by_name: 'Ana', answered_at: signed.answered_at, answer_source: 'app' };
    expect(await store.rules(org)).toEqual([]);
    check(await admin.from('decisions').update(yes).eq('id', idOf('tests')));
    expect(await store.rules(org)).toMatchObject([{ agentId: agent, rule: 'tests', text: 'Añade pruebas.', by: 'Ana' }]);
    check(await admin.from('answers').update({ undone_at: new Date().toISOString() }).eq('decision_id', idOf('tests')));
    expect(await store.rules(org)).toEqual([]);
  });

  it('approved work is there to start until claimed, comes back when given back, and is not asked again', async () => {
    const store = supabaseMandateStore(admin);
    const mine = async () => (await store.approved()).filter((x) => x.decisionId === idOf('work'));
    const at = new Date().toISOString();
    const yes = { answer: 'ok', answered_by: ana, answered_by_name: 'Ana', answered_at: at };
    check(await admin.from('answers').insert({ ...yes, org_id: org, agent_id: agent, source: 'decision', decision_id: idOf('work'), action: 'ok' }));
    check(await admin.from('decisions').update({ ...yes, answer_source: 'app', written_back_at: at }).eq('id', idOf('work')));
    expect(await mine()).toEqual([{ decisionId: idOf('work'), agentId: agent, brief: 'Ordena los avisos', approvedBy: ana }]);
    expect(await store.claim(idOf('work'))).toBe(true);
    expect(await store.claim(idOf('work'))).toBe(false);
    expect(await mine()).toEqual([]);
    await store.release(idOf('work'));
    expect(await mine()).toHaveLength(1);
    expect(await store.asked(org, new Date(Date.now() - 86_400_000))).toEqual([{ agentId: agent, ...from }]);
  });
});
