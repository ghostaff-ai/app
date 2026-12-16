// An agent's photo as the store writes it, on Postgres (sede-and-trays.md, PR 4): the whole photo in
// `drawn_blocks` and `drawn_proposal`, which the app reads, and for the apps built before 2026-12-09 a
// copy with each new kind of block as a list naming it. Skipped unless a Postgres is given; CI's
// database lane gives one (`pnpm test:db`).

import { randomUUID } from 'node:crypto';
import type { Block } from '@ghostaff/shared';
import { getAgentPhoto } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseRecordStore } from '../src/recordStore';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

const cohorts: Block = {
  kind: 'cohorts',
  title: 'Siguen jugando',
  unit: '%',
  period: 'mes',
  cohorts: [
    { label: 'oct 2026', values: [100, 41, 33] },
    { label: 'nov 2026', values: [100, 48] },
  ],
  highlight: 'nov 2026',
};
const figure: Block = { kind: 'figure', title: 'Jugadores', value: 1284, unit: null, change: null, period: null };
const bars: Block = { kind: 'bars', title: 'Por provincia', unit: null, bars: [{ label: 'Madrid', value: 3, marked: false }, { label: 'Álava', value: 2, marked: true }] };

describe.skipIf(!url || !key)('an agent photo with new kinds of block, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const agent = randomUUID();
  let user = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    user = u.data.user.id;
    const steps = [
      () => admin.from('organizations').insert({ id: org, slug: `o-${run}`, name: 'Acme', kind: 'company', created_by: user }),
      () => admin.from('agents').insert({ id: agent, org_id: org, name: 'Producto', ghost: 'base', department: 'producto' }),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', org);
    if (user) await admin.auth.admin.deleteUser(user);
  });

  it('stores the whole photo for the app, and one older apps can draw', async () => {
    await supabaseRecordStore(admin).setPhoto({
      orgId: org,
      agentId: agent,
      blocks: [figure, cohorts],
      proposal: { title: 'Por provincia', why: 'Para ver dónde crece.', block: bars },
      archived: [figure],
      skipped: [],
      sha: 'abc',
      updatedAt: '2026-12-09T10:00:00.000Z',
    });
    const { data } = await admin.from('agent_photos').select('blocks, proposal, drawn_blocks, drawn_proposal').eq('agent_id', agent).single();
    expect(data?.drawn_blocks).toEqual([figure, cohorts]);
    expect(data?.drawn_proposal).toEqual({ title: 'Por provincia', why: 'Para ver dónde crece.', block: bars });
    const update = { title: 'Actualiza Ghostaff para ver este gráfico.', detail: null, state: null };
    expect(data?.blocks).toEqual([figure, { kind: 'list', title: 'Siguen jugando', items: [update] }]);
    expect(data?.proposal).toEqual({ title: 'Por provincia', why: 'Para ver dónde crece.', block: { kind: 'list', title: 'Por provincia', items: [update] } });

    // What the app reads of it: the whole photo.
    const photo = await getAgentPhoto(admin, agent);
    expect(photo?.blocks).toEqual([figure, cohorts]);
    expect(photo?.proposal?.block).toEqual(bars);
    expect(photo?.archived).toEqual([figure]);
  });
});
