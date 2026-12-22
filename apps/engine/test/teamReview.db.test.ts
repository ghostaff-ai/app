// What Dirección's reviews read (teamReview.ts), against a real Postgres, skipped unless one is given; CI's
// database lane gives one (`pnpm test:db`). It makes its own organisation, people, agents, runs, decisions and
// proposals, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseJobStore } from '../src/jobsStore';
import { unaskedSettingsTools } from '../src/settings';
import { supabaseTeamStore } from '../src/teamReview';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('Dirección\'s reviews of the team, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const main = randomUUID();
  const redes = randomUUID();
  const cuentas = randomUUID();
  const thread = randomUUID();
  const users: string[] = [];
  const now = new Date();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const who of ['ana', 'bea']) {
      const { data, error } = await admin.auth.admin.createUser({ email: `${who}-${orgId}@example.test`, password: `pw-${randomUUID()}`, email_confirm: true });
      if (error) throw error;
      users.push(data.user.id);
    }
    const [ana, bea] = users as [string, string];
    const steps = [
      () => admin.from('organizations').insert({ id: orgId, slug: `tr-${orgId.slice(0, 8)}`, name: 'Panadería' }),
      () =>
        admin.from('memberships').insert([
          { org_id: orgId, user_id: ana, role: 'owner', display_name: 'Ana' },
          { org_id: orgId, user_id: bea, role: 'member', display_name: 'Bea' },
        ]),
      () =>
        admin.from('agents').insert([
          { id: main, org_id: orgId, name: 'Dirección', ghost: 'secretaria', department: 'direccion', is_main: true, member_default: 'talk', schedule: null, reports_to: ana },
          { id: redes, org_id: orgId, name: 'Redes', ghost: 'redes', department: 'marketing', is_main: false, member_default: 'read', schedule: '0 8 * * *', reports_to: null, reports_to_agent: main },
          { id: cuentas, org_id: orgId, name: 'Cuentas', ghost: 'finanzas', department: 'finanzas', is_main: false, member_default: 'none', schedule: null, reports_to: ana },
        ]),
      () =>
        admin.from('agent_runs').insert([
          { org_id: orgId, agent_id: redes, origin: 'schedule', state: 'failed', summary: 'No había cuenta de Claude', started_at: hoursAgo(5), finished_at: hoursAgo(5) },
          { org_id: orgId, agent_id: redes, origin: 'schedule', state: 'skipped', skip_reason: 'busy', started_at: hoursAgo(30), finished_at: hoursAgo(30) },
          { org_id: orgId, agent_id: redes, origin: 'schedule', state: 'done', summary: 'ok', started_at: hoursAgo(50), finished_at: hoursAgo(50) },
          { org_id: orgId, agent_id: cuentas, origin: 'schedule', state: 'failed', summary: 'Secreto de Cuentas', started_at: hoursAgo(2), finished_at: hoursAgo(2) },
        ]),
      () =>
        admin.from('decisions').insert({
          org_id: orgId, record_id: 'a', source_path: 'por-decidir/a.yaml', area: 'marketing', kind: 'precio', question: '¿A?', context: 'ctx',
          proposed_by: 'redes', created_on: new Date(now.getTime() - 4 * 86_400_000).toISOString().slice(0, 10), agent_id: redes,
        }),
      () => admin.from('agent_photos').insert({ agent_id: redes, org_id: orgId, sha: 'a', drawn_blocks: [{ kind: 'figure', title: 'Seguidores' }, { kind: 'figure', title: 'Altas' }], updated_at: hoursAgo(24 * 9) }),
      // It answers in chat, so it has no run to show it worked: its old numbers count all the same.
      () => admin.from('agent_photos').insert({ agent_id: main, org_id: orgId, sha: 'b', drawn_blocks: [{ kind: 'figure', title: 'Equipo' }], updated_at: hoursAgo(24 * 9) }),
      () => admin.from('connections').insert({ org_id: orgId, kind: 'ai', provider: 'claude', method: 'subscription', hint: 'ana@x', status: 'failing', status_reason: 'refused', position: 0, connected_by: users[0], connected_by_name: 'Ana' }),
      () => admin.from('threads').insert({ id: thread, org_id: orgId, agent_id: main, title: 'Dirección', kind: 'agent' }),
    ];
    for (const step of steps) {
      const r = await step();
      if (r.error) throw r.error;
    }
    const { data: daily } = await admin.from('agent_routines').select('id').eq('agent_id', main).eq('duty', 'team_daily').single();
    const msg = randomUUID();
    const other = randomUUID();
    for (const r of [
      await admin.from('messages').insert([
        { id: msg, thread_id: thread, org_id: orgId, author_kind: 'agent', author_agent: main, author_name: 'Dirección', parts: [], state: 'done', routine_id: daily!.id },
        { id: other, thread_id: thread, org_id: orgId, author_kind: 'agent', author_agent: main, author_name: 'Dirección', parts: [], state: 'done', routine_id: null },
      ]),
      await admin.from('agent_actions').insert([
        { org_id: orgId, thread_id: thread, message_id: msg, agent_id: main, tool: 'settings_agent_reports_to', input: { agent_id: redes, user_id: bea }, label: 'Redes responde ante Bea', status: 'rejected', decided_at: hoursAgo(1) },
        { org_id: orgId, thread_id: thread, message_id: other, agent_id: main, tool: 'settings_create_agent', input: {}, label: 'Añadir a Ventas', status: 'pending' },
      ]),
    ]) {
      if (r.error) throw r.error;
    }
  });

  afterAll(async () => {
    if (admin) {
      // A cleanup that fails leaves rows behind for the next run: say so (an organisation with a boss and its helper once could not be deleted).
      const { error } = await admin.from('organizations').delete().eq('id', orgId);
      if (error) throw error;
    }
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it('every main agent has its three reviews, nobody\'s', async () => {
    const { data } = await admin.from('agent_routines').select('duty, created_by, kind, month_day').eq('agent_id', main).order('duty');
    expect(data).toEqual([
      { duty: 'team_daily', created_by: null, kind: 'days', month_day: null },
      { duty: 'team_shape', created_by: null, kind: 'monthly', month_day: 1 },
      { duty: 'team_weekly', created_by: null, kind: 'days', month_day: null },
    ]);
  });

  it('reads how each agent every member sees did, its decisions waiting and the AI accounts', async () => {
    const r = await supabaseTeamStore(admin).report(orgId, now);
    expect(r.agents.map((a) => a.name).sort()).toEqual(['Dirección', 'Redes']);
    const red = r.agents.find((a) => a.name === 'Redes')!;
    expect(red).toMatchObject({
      runs: 'chat_only',
      // Dirección's helper: it answers to its boss, by name.
      answersTo: 'Dirección',
      day: { done: 0, failed: 1, skipped: 0 },
      week: { done: 1, failed: 1, skipped: 1 },
      failures: [{ said: 'No había cuenta de Claude' }],
      skippedWhy: { busy: 1 },
      idle: false,
      decisionsWaiting: 1,
      oldestWaitingDays: 4,
      widgets: { count: 2, proposing: false },
      widgetsNeed: 'out_of_date',
    });
    expect(red.timetable).toMatch(/8:00/);
    expect(r.agents.find((a) => a.name === 'Dirección')).toMatchObject({ answersTo: 'Ana', idle: false, widgets: { count: 1 }, widgetsNeed: 'out_of_date' });
    expect(JSON.stringify(r)).not.toContain('Secreto de Cuentas');
    expect(r.aiAccounts).toEqual([{ name: 'claude (ana@x)', status: 'failing', why: 'refused', limits: {} }]);
  });

  it('says an agent was left without work, from what its runs said and left, never of one not everyone sees', async () => {
    const jobs = supabaseJobStore(admin);
    const ids: string[] = [];
    const ran = async (agentId: string, over: Partial<Parameters<typeof jobs.finishRun>[1]>) => {
      const id = await jobs.startRun({ orgId, agentId, origin: 'schedule', requestedBy: null, threadId: null, messageId: null });
      ids.push(id);
      expect(await jobs.finishRun(id, { state: 'done', summary: 'SIN NOVEDAD', noteworthy: false, decisionsOpened: 0, ...over })).toBe(true);
    };
    const turn = async (on: boolean) => {
      const { error } = await admin.from('organizations').update({ runs_between_answers: on }).eq('id', orgId);
      if (error) throw error;
    };
    try {
      for (const why of ['no_approved_work', 'no_approved_work', 'waiting_person'] as const) await ran(redes, { nothingWhy: why, pushedWork: true });
      await ran(redes, { nothingWhy: 'no_approved_work', pushedWork: true, pushedCode: true });
      for (let i = 0; i < 3; i++) await ran(cuentas, { nothingWhy: 'waiting_outside' });
      // Only where it is on.
      expect((await supabaseTeamStore(admin).report(orgId, new Date())).agents.find((a) => a.id === redes)!.withoutWork).toBeNull();
      await turn(true);
      const r = await supabaseTeamStore(admin).report(orgId, new Date());
      // With its run of the week that gave no reason, five of its own.
      expect(r.agents.find((a) => a.id === redes)!.withoutWork).toEqual({
        ownRuns: 5, foundNothing: 3, reasons: { no_approved_work: 2, waiting_person: 1 }, contradicted: 1, left: { code: 1, filesOnly: 3, decisions: 0, told: 0 },
      });
      expect(JSON.stringify(r)).not.toContain('waiting_outside');
    } finally {
      await admin.from('agent_runs').delete().in('id', ids);
      await turn(false);
    }
  });

  it('remembers what the reviews proposed and what became of it, not what someone asked for', async () => {
    const r = await supabaseTeamStore(admin).report(orgId, now);
    expect(r.proposals).toMatchObject([{ tool: 'settings_agent_reports_to', input: { agent_id: redes, user_id: users[1] }, status: 'rejected' }]);
  });

  it('remembers a decision a review asked as one of its proposals, by its class and question (agents-under-agents.md, decision 12)', async () => {
    const { data: msgs } = await admin.from('messages').select('id, routine_id').eq('thread_id', thread);
    const review = msgs!.find((m) => m.routine_id)!.id;
    const ordinary = msgs!.find((m) => !m.routine_id)!.id;
    const row = (record: string, origin: string, over: Record<string, unknown>) => ({
      org_id: orgId, record_id: record, source_path: `por-decidir/${record}.yaml`, area: 'direccion', kind: 'forma-del-equipo', question: `¿${record}?`, context: 'ctx',
      proposed_by: 'secretaria', created_on: now.toISOString().slice(0, 10), agent_id: main, origin_message: origin, ...over,
    });
    const ins = await admin.from('decisions').insert([
      row('juntar', review, { answer: 'no', answered_at: hoursAgo(2), answered_by_name: 'Ana', answer_source: 'app' }),
      row('pedida', ordinary, {}),
    ]).select('id');
    if (ins.error) throw ins.error;
    try {
      const r = await supabaseTeamStore(admin).report(orgId, now);
      expect(r.proposals.map((p) => [p.tool, p.status]).sort()).toEqual([
        ['pedir_decision', 'rejected'],
        ['settings_agent_reports_to', 'rejected'],
      ]);
      expect(r.proposals.find((p) => p.tool === 'pedir_decision')).toMatchObject({ input: { tipo: 'forma-del-equipo', pregunta: '¿juntar?' }, label: '¿juntar?' });
    } finally {
      await admin.from('decisions').delete().in('id', ins.data.map((d) => d.id));
    }
  });

  it('reads the team\'s shape for the monthly look only, of the agents every member sees (agents-under-agents.md, decision 12)', async () => {
    const store = supabaseTeamStore(admin);
    expect((await store.report(orgId, now, 'team_weekly')).shape).toBeUndefined();
    const set = await admin.from('agents').update({ secrets: { META_TOKEN: 'meta', META_PAGE_TOKEN: 'meta', CORREO_PASSWORD: 'correo' }, accounts: ['google'], description: 'Lleva las redes.' }).eq('id', redes);
    if (set.error) throw set.error;
    const routine = randomUUID();
    const checkIn = randomUUID();
    const decision = randomUUID();
    const withdrawn = randomUUID();
    for (const r of [
      await admin.from('agent_routines').insert({ id: routine, org_id: orgId, agent_id: redes, created_by: users[0], title: 'Resumen', instruction: 'Resume la semana.', kind: 'days', weekdays: [1], hour: 9 }),
      // One of Dirección's questions to a person is not one of its scheduled tasks.
      await admin.from('agent_routines').insert({ id: checkIn, org_id: orgId, agent_id: main, created_by: users[0], title: '¿Qué tal el día?', instruction: 'Pregunta.', kind: 'days', weekdays: [5], hour: 20, check_in: 'dia' }),
      // One it withdrew unanswered was asked of nobody.
      await admin.from('decisions').insert({
        id: withdrawn, org_id: orgId, record_id: 'retirada', source_path: 'por-decidir/retirada.yaml', area: 'marketing', kind: 'serie', question: '¿C?', context: 'ctx',
        proposed_by: 'redes', created_on: now.toISOString().slice(0, 10), agent_id: redes, closed_at: hoursAgo(1),
      }),
      await admin.from('decisions').insert({
        id: decision, org_id: orgId, record_id: 'b', source_path: 'por-decidir/b.yaml', area: 'marketing', kind: 'serie', question: '¿B?', context: 'ctx',
        proposed_by: 'redes', created_on: now.toISOString().slice(0, 10), agent_id: redes, answer: 'ok', options: [{ id: 'esta', text: 'Esta' }, { id: 'otra', text: 'Otra' }], answer_option: 'otra', recommended_option: 'esta', answered_at: hoursAgo(3), answered_by_name: 'Ana', answer_source: 'record',
      }),
    ]) {
      if (r.error) throw r.error;
    }
    try {
      const r = await store.report(orgId, now, 'team_shape');
      expect(r.shape!.map((a) => a.name).sort()).toEqual(['Dirección', 'Redes']);
      expect(r.shape!.find((a) => a.id === main)).toMatchObject({ answersTo: { person: 'Ana' }, helpers: ['Redes'] });
      expect(r.shape!.find((a) => a.id === redes)).toMatchObject({
        description: 'Lleva las redes.',
        // The organisation's keys it uses, once each: not the names it reads them under.
        keys: ['correo', 'meta'],
        accounts: ['google'],
        answersTo: { agent: 'Dirección' },
        routines: [{ title: 'Resumen', paused: false }],
        runs: 2,
        decisions: { asked: 2, answered: 1, against: 1 },
      });
      // Its reviews and its questions are not its scheduled tasks.
      expect(r.shape!.find((a) => a.id === main)!.routines).toEqual([]);
    } finally {
      await admin.from('agent_routines').delete().in('id', [routine, checkIn]);
      await admin.from('decisions').delete().in('id', [decision, withdrawn]);
    }
  });

  it('offers the step a streak of OKs earned, which Dirección can propose with nobody there, once (slice 3)', async () => {
    const ok = (i: number, over: Record<string, unknown> = {}) => ({
      org_id: orgId, record_id: `serie-${i}`, source_path: `por-decidir/serie-${i}.yaml`, area: 'marketing', kind: 'abrir-serie', question: '¿A?', context: 'ctx',
      proposed_by: 'redes', created_on: '2026-12-01', agent_id: redes, answer: 'ok', answer_note: null, answered_at: hoursAgo(100 - i), answered_by_name: 'Ana', answer_source: 'record', ...over,
    });
    const store = supabaseTeamStore(admin);
    const earned = async () => (await store.report(orgId, now)).agents.find((a) => a.id === redes)!.earned;
    const insert = async (table: string, rows: object | object[]) => {
      const { error } = await admin.from(table).insert(rows as never);
      if (error) throw error;
    };
    await insert('decisions', Array.from({ length: 9 }, (_, i) => ok(i)));
    expect(await earned()).toEqual([]);
    await insert('decisions', ok(9));
    const step = { kind: 'decision:abrir-serie', title: 'abrir-serie', level: null, next: 'veto', yes: 'OK' };
    expect(await earned()).toEqual([step]);

    // The turn is nobody's: the engine reads the levels and prepares the card an owner approves.
    const tools = unaskedSettingsTools(admin, orgId, main, true);
    const read = JSON.parse((await tools.run('settings_read', {})).content as string) as { agents: Array<{ id: string; decides_alone: unknown[] }> };
    expect(read.agents.find((a) => a.id === redes)!.decides_alone).toContainEqual({ kind: step.kind, name: 'abrir-serie', level: 'unset' });
    const input = { agent_id: redes, kind: step.kind, level: 'veto' };
    expect(await tools.describe!('settings_agent_autonomy', input)).toMatchObject({ preview: expect.stringContaining('Después: Lo hace y puedo vetarlo') });

    // Once approved and taken back by an owner, or said no to, it is not offered again.
    const { data: msg } = await admin.from('messages').select('id').eq('org_id', orgId).not('routine_id', 'is', null).single();
    const action = randomUUID();
    await insert('agent_actions', { id: action, org_id: orgId, thread_id: thread, message_id: msg!.id, agent_id: main, tool: 'settings_agent_autonomy', input, label: 'x', status: 'done', decided_at: hoursAgo(1) });
    expect(await earned()).toEqual([]);
    // While the level it gave stands, the next step is earned with answers of its own.
    await insert('agent_autonomy', { org_id: orgId, agent_id: redes, kind: step.kind, level: 'veto', updated_at: hoursAgo(80) });
    expect(await earned()).toEqual([]);
    await insert('decisions', Array.from({ length: 10 }, (_, i) => ok(20 + i, { answered_at: hoursAgo(40 - i) })));
    expect(await earned()).toEqual([{ ...step, level: 'veto', next: 'alone' }]);
    // Waiting, however old, or said no to lately, though it was made long ago: not offered. Said no to long ago: offered.
    const daysAgo = (d: number) => hoursAgo(24 * d);
    const left: Array<[object, number]> = [
      [{ status: 'pending', created_at: daysAgo(61), decided_at: null }, 0],
      [{ status: 'rejected', decided_at: daysAgo(1) }, 0],
      [{ status: 'rejected', decided_at: daysAgo(61) }, 1],
    ];
    for (const [change, offered] of left) {
      const r = await admin.from('agent_actions').update(change).eq('id', action);
      if (r.error) throw r.error;
      expect(await earned()).toHaveLength(offered);
    }
    await admin.from('agent_actions').delete().eq('id', action);
  });

  it('names a legacy job of its project that tried to work without its row, until it is imported (slice 4)', async () => {
    const project = `tr-${orgId.slice(0, 8)}.iam.gserviceaccount.com`;
    const ins = await admin.from('agents').insert({
      org_id: orgId, name: 'Correo', ghost: 'base', department: 'direccion', is_main: false, runner: 'ordago_job',
      job_project: 'ordago-agentes', job_region: 'europe-west1', job_name: 'correo', job_identity: `ordago-correo@${project}`,
    });
    if (ins.error) throw ins.error;
    const jobs = supabaseJobStore(admin);
    await jobs.noteStray!(`ordago-releaser@${project}`, 'releaser');
    await jobs.noteStray!(`ordago-releaser@${project}`, null);
    const r = await supabaseTeamStore(admin).report(orgId, new Date());
    expect(r.strays).toMatchObject([{ slug: 'releaser', alreadyInGhostaff: false, account: `ordago-releaser@${project}`, times: 2 }]);

    // One moved to our runner (its account no longer on its row) whose old timetable still fires is known by its slug;
    // one last seen over a week ago is left out.
    const moved = await admin.from('agents').insert({ org_id: orgId, name: 'SEO', slug: 'seo', ghost: 'base', department: 'marketing', is_main: false, runner: 'ghostaff', task: 'Mira el SEO.', model: 'claude-opus-5-5', tools: ['Read'], max_turns: 10 });
    if (moved.error) throw moved.error;
    await jobs.noteStray!(`ordago-seo@${project}`, 'seo');
    await jobs.noteStray!(`ordago-viejo@${project}`, 'viejo');
    const old = await admin.from('stray_jobs').update({ last_seen_at: new Date(Date.now() - 8 * 86_400_000).toISOString() }).eq('identity', `ordago-viejo@${project}`);
    if (old.error) throw old.error;
    const later = await supabaseTeamStore(admin).report(orgId, new Date());
    expect(later.strays.map((x) => [x.slug, x.alreadyInGhostaff]).sort()).toEqual([['releaser', false], ['seo', true]]);

    const imported = await admin.from('agents').insert({
      org_id: orgId, name: 'Releaser', ghost: 'base', department: 'producto', is_main: false, runner: 'ordago_job',
      job_project: 'ordago-agentes', job_region: 'europe-west1', job_name: 'releaser', job_identity: `ordago-releaser@${project}`,
    });
    if (imported.error) throw imported.error;
    expect((await supabaseTeamStore(admin).report(orgId, new Date())).strays.map((x) => x.slug)).toEqual(['seo']);
  });

  it('reads whether the list of what to know exists, and what the record did not hold this week, of the agents every member sees', async () => {
    const before = await supabaseTeamStore(admin).report(orgId, new Date());
    expect(before.knowledge).toEqual({ listed: false, unanswered: [] });
    const replies = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const steps = [
      () =>
        admin.from('messages').insert(
          replies.map((id) => ({ id, thread_id: thread, org_id: orgId, author_kind: 'agent', author_agent: main, author_name: 'Dirección', parts: [], state: 'done' })),
        ),
      () =>
        admin.from('record_questions').insert([
          { org_id: orgId, agent_id: main, reply_id: replies[0], sources: [], missing: 'Cómo facturáis', created_at: hoursAgo(5) },
          { org_id: orgId, agent_id: main, reply_id: replies[1], sources: ['a.md'], missing: null, created_at: hoursAgo(4) },
          // Cuentas is not every member's: what it was asked stays out of a review everyone reads.
          { org_id: orgId, agent_id: cuentas, reply_id: replies[2], sources: [], missing: 'Secreto de Cuentas', created_at: hoursAgo(3) },
          { org_id: orgId, agent_id: main, reply_id: replies[3], sources: [], missing: 'Hace un mes', created_at: hoursAgo(24 * 9) },
        ]),
      () => admin.from('record_files').insert({ org_id: orgId, path: 'memoria/empresa/lo-que-hay-que-saber.md', content: '# Lo que hay que saber de la empresa\n', sha: 'k', size: 37 }),
    ];
    for (const step of steps) {
      const r = await step();
      if (r.error) throw r.error;
    }
    const after = await supabaseTeamStore(admin).report(orgId, new Date());
    expect(after.knowledge).toEqual({ listed: true, unanswered: [{ at: expect.any(String), agent: 'Dirección', missing: 'Cómo facturáis' }] });
  });
});
