// An agent withdrawing its own decision (`retirar_decision`, card-screen.md, PR 3): the row read and checked
// against the agent and its organisation on Postgres, before anything touches the record. Skipped unless a
// Postgres is given; CI's database lane gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decisionWithdrawer } from '../src/decisionAsks';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('withdrawing a decision, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const acme = randomUUID();
  const other = randomUUID();
  const redes = randomUUID();
  const finanzas = randomUUID();
  let user = '';
  const ids = { open: randomUUID(), answered: randomUUID(), closed: randomUUID(), elsewhere: randomUUID() };

  const row = (id: string, org: string, agent: string, extra: Record<string, unknown> = {}) => ({
    id,
    org_id: org,
    agent_id: agent,
    record_id: `d-${id.slice(0, 8)}`,
    source_path: `por-decidir/d-${id.slice(0, 8)}.yaml`,
    area: 'marketing',
    kind: 'publicar',
    question: '¿Publico?',
    context: 'c',
    proposed_by: 'redes',
    created_on: '2026-12-07',
    ...extra,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    user = u.data.user.id;
    const orgs = await admin.from('organizations').insert([
      { id: acme, slug: `a-${run}`, name: 'Acme', kind: 'company', created_by: user },
      { id: other, slug: `o-${run}`, name: 'Otra', kind: 'company', created_by: user },
    ]);
    if (orgs.error) throw orgs.error;
    const a = await admin.from('agents').insert([
      { id: redes, org_id: acme, name: 'Redes', ghost: 'redes', department: 'marketing' },
      { id: finanzas, org_id: other, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas' },
    ]);
    if (a.error) throw a.error;
    const d = await admin.from('decisions').insert([
      row(ids.open, acme, redes),
      row(ids.answered, acme, redes, { answer: 'ok', answered_at: new Date().toISOString(), answered_by_name: 'Ana' }),
      row(ids.closed, acme, redes, { closed_at: new Date().toISOString() }),
      row(ids.elsewhere, other, finanzas),
    ]);
    if (d.error) throw d.error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().in('id', [acme, other]);
    if (user) await admin.auth.admin.deleteUser(user);
  });

  const attempt = async (decisionId: string, orgId = acme, agentId = redes) => {
    const removed: { orgId: string; path: string; why: string }[] = [];
    const outcome = await decisionWithdrawer(admin, async (a) => {
      removed.push(a);
      return true;
    })({ orgId, agentId, decisionId, why: 'Ya no hace falta' });
    return { outcome, removed };
  };

  it('removes the agent’s own open decision from its file in the record', async () => {
    const { outcome, removed } = await attempt(ids.open);
    expect(outcome).toBe('withdrawn');
    expect(removed).toEqual([{ orgId: acme, path: `por-decidir/d-${ids.open.slice(0, 8)}.yaml`, why: 'Ya no hace falta' }]);
  });

  it('closes the row before touching the record, so an answer arriving meanwhile is refused', async () => {
    const id = randomUUID();
    const ins = await admin.from('decisions').insert(row(id, acme, redes));
    if (ins.error) throw ins.error;
    let closedWhileRemoving: string | null = null;
    const outcome = await decisionWithdrawer(admin, async () => {
      const { data } = await admin.from('decisions').select('closed_at').eq('id', id).single<{ closed_at: string | null }>();
      closedWhileRemoving = data?.closed_at ?? null;
      return true;
    })({ orgId: acme, agentId: redes, decisionId: id, why: 'x' });
    expect(outcome).toBe('withdrawn');
    expect(closedWhileRemoving).not.toBeNull();
  });

  it('opens it again when the record can’t be reached, or removing the file fails', async () => {
    const id = randomUUID();
    const ins = await admin.from('decisions').insert(row(id, acme, redes));
    if (ins.error) throw ins.error;
    const closedAt = async () => (await admin.from('decisions').select('closed_at').eq('id', id).single<{ closed_at: string | null }>()).data?.closed_at;
    expect(await decisionWithdrawer(admin, async () => false)({ orgId: acme, agentId: redes, decisionId: id, why: 'x' })).toBe('no-record');
    expect(await closedAt()).toBeNull();
    await expect(
      decisionWithdrawer(admin, async () => {
        throw new Error('the record kept moving');
      })({ orgId: acme, agentId: redes, decisionId: id, why: 'x' }),
    ).rejects.toThrow('kept moving');
    expect(await closedAt()).toBeNull();
  });

  it('never touches one answered, closed, another agent’s or another organisation’s', async () => {
    expect(await attempt(ids.answered)).toEqual({ outcome: 'answered', removed: [] });
    expect(await attempt(ids.closed)).toEqual({ outcome: 'closed', removed: [] });
    expect(await attempt(ids.open, acme, finanzas)).toEqual({ outcome: 'not-yours', removed: [] });
    expect(await attempt(ids.elsewhere)).toEqual({ outcome: 'not-found', removed: [] });
    expect(await attempt('not-an-id')).toEqual({ outcome: 'not-found', removed: [] });
  });
});
