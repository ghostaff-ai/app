// The runs' stores (jobsStore.ts) against a real Postgres, skipped unless one is given. CI's
// `Row-level security (pgTAP)` lane runs it against its local Supabase (`pnpm test:db`).
// jobs.test.ts and runner.test.ts drive these stores' fakes; this checks the database takes
// each conditional update the way those fakes assume: a nonce claimed once, a pause and a
// resume that move only the run they read, a schedule compared on the timestamp read back.
// Against the local Supabase (`pnpm db:start`): `pnpm test:db`.
//
// It makes its own organisation and agents, and removes them after.

import { randomUUID } from 'node:crypto';
import { setDecisionProblems } from '@ghostaff/shared/record';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunBusy } from '../src/jobs';
import { supabaseJobStore, supabaseRunnerStore, supabaseSpareStore } from '../src/jobsStore';
import { hashNonce } from '../src/runner';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

const run = (orgId: string, agentId: string, more: { nonceHash?: string; deadlineAt?: string; origin?: 'person' | 'schedule' | 'fill' } = {}) => ({
  orgId,
  agentId,
  origin: more.origin ?? ('person' as const),
  requestedBy: null,
  threadId: null,
  messageId: null,
  ...(more.nonceHash ? { nonceHash: more.nonceHash } : {}),
  ...(more.deadlineAt ? { deadlineAt: more.deadlineAt } : {}),
});
const finished = { state: 'done' as const, summary: 'Hecho.', noteworthy: false, decisionsOpened: 0 };

describe.skipIf(!url || !key)('the runs’ stores, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  // Each test its own agent: an agent holds one running run with a nonce at a time.
  const agents = { busy: randomUUID(), spec: randomUUID(), pause: randomUUID(), stale: randomUUID(), schedule: randomUUID(), chat: randomUUID(), job: randomUUID(), fills: randomUUID(), unread: randomUUID() };
  const identity = `redes-${orgId.slice(0, 8)}@ordago-test.iam.gserviceaccount.com`;

  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    check(await admin.from('organizations').insert({ id: orgId, slug: `j${orgId.slice(0, 8)}`, name: 'Ejecuciones' }));
    const ours = { runner: 'ghostaff', task: 'Revisa el correo.', model: 'claude-sonnet-4-5', tools: ['Read'], max_turns: 20 };
    check(
      await admin.from('agents').insert([
        { id: agents.busy, org_id: orgId, name: 'Uno', ghost: 'base', department: 'direccion', slug: 'uno', ...ours },
        { id: agents.spec, org_id: orgId, name: 'Dos', ghost: 'base', department: 'direccion', slug: 'dos', ...ours },
        { id: agents.pause, org_id: orgId, name: 'Tres', ghost: 'base', department: 'direccion', slug: 'tres', ...ours },
        { id: agents.stale, org_id: orgId, name: 'Cuatro', ghost: 'base', department: 'direccion', slug: 'cuatro', ...ours },
        { id: agents.schedule, org_id: orgId, name: 'Cinco', ghost: 'base', department: 'direccion', slug: 'cinco', schedule: '0 9 * * *', ...ours },
        { id: agents.chat, org_id: orgId, name: 'Charla', ghost: 'base', department: 'marketing', slug: 'charla' },
        { id: agents.fills, org_id: orgId, name: 'Seis', ghost: 'base', department: 'producto', slug: 'seis', fills_spare: true, ...ours },
        { id: agents.unread, org_id: orgId, name: 'Siete', ghost: 'base', department: 'marketing', slug: 'siete', ...ours },
        {
          id: agents.job,
          org_id: orgId,
          name: 'Redes',
          ghost: 'redes',
          department: 'marketing',
          slug: 'redes',
          runner: 'ordago_job',
          job_project: 'ordago-test',
          job_region: 'europe-west1',
          job_name: 'agente-redes',
          job_identity: identity,
        },
        // Rows of different shapes: what one leaves out takes the column's default, not null.
      ], { defaultToNull: false }),
    );
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
  });

  it('a run’s decisions take the place of the lines that named them in its message, in the order it gave', async () => {
    const store = supabaseJobStore(admin);
    const agent = { id: agents.chat, orgId, name: 'Charla', ghost: 'base' as const, department: 'marketing', runner: 'none' as never };
    const lines = '\nTe he dejado 2 decisiones:\n• ¿Una?\n• ¿Dos?';
    const id = await store.postToAgentChat(agent, `Revisado.\n<nivel>te_necesita</nivel>\n${lines}`);
    const parts = async () => (check(await admin.from('messages').select('parts, ping').eq('id', id).single()) as { parts: unknown[]; ping: string });
    const asked = [{ id: 'charla-una', question: '¿Una?' }, { id: 'charla-dos', question: '¿Dos?' }];
    const row = (record_id: string, question: string) => ({ org_id: orgId, record_id, source_path: `por-decidir/${record_id}.yaml`, area: 'marketing', kind: 'prueba', question, context: 'c', proposed_by: 'charla', created_on: '2026-12-17' });
    check(await admin.from('decisions').insert(row('charla-una', '¿Una?')));
    // One of them isn't in the database: the message keeps naming both.
    expect(await store.attachDecisions(id, orgId, asked, lines)).toBe(false);
    expect(JSON.stringify((await parts()).parts)).toContain('• ¿Dos?');
    check(await admin.from('decisions').insert(row('charla-dos', '¿Dos?')));
    expect(await store.attachDecisions(id, orgId, asked, lines)).toBe(true);
    const after = await parts();
    expect(after.parts).toEqual([
      { type: 'text', text: 'Revisado.' },
      { type: 'decision', decisionId: expect.any(String), question: '¿Una?' },
      { type: 'decision', decisionId: expect.any(String), question: '¿Dos?' },
    ]);
    expect(after.ping).toBe('te_necesita');
  });

  it('reads what the sync left unread of an agent’s photo, trays and collections, and nothing of another’s', async () => {
    const store = supabaseRunnerStore(admin);
    expect(await store.unreadFiles(agents.unread)).toEqual({ photo: null, widgets: null, trays: [], collections: [], decisions: [] });
    const proposal = { index: -1, reason: 'la propuesta: motivo pasa de 200 caracteres' };
    check(await admin.from('agent_photos').insert({ agent_id: agents.unread, org_id: orgId, sha: 'a', skipped: [proposal], drawn_blocks: [{ kind: 'figure', title: 'Saldo' }], updated_at: '2026-12-01T08:00:00Z' }));
    const actions = [{ id: 'si', label: 'Sí' }, { id: 'no', label: 'No' }];
    check(
      await admin.from('trays').insert([
        { org_id: orgId, agent_id: agents.unread, name: 'radar', title: 'Radar', actions, sha: 'b', error: 'no es YAML válido' },
        { org_id: orgId, agent_id: agents.busy, name: 'otra', title: 'Otra', actions, sha: 'c', error: 'de otro agente' },
      ]),
    );
    const stages = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    check(await admin.from('collections').insert({ org_id: orgId, agent_id: agents.unread, name: 'organizadores', title: 'Organizadores', stages, sha: 'd', skipped: [{ index: 0, reason: 'falta fase' }] }));
    const problem = (recordId: string, agentId: string, reason = 'no se puede leer') => ({ recordId, agentId, reason });
    await setDecisionProblems(admin, orgId, [problem('redes-vieja', agents.unread), problem('redes-mala', agents.unread), problem('otra', agents.busy)]);
    // The next sync's list replaces it: one fixed since is gone, one still wrong says why now.
    await setDecisionProblems(admin, orgId, [problem('redes-mala', agents.unread, 'la pregunta es larga'), problem('otra', agents.busy)]);
    // A first photo nothing of which could be read isn't an agent with no widgets.
    check(await admin.from('agent_photos').insert({ agent_id: agents.busy, org_id: orgId, sha: 'a', error: 'no es YAML válido' }));
    expect((await store.unreadFiles(agents.busy)).widgets).toBe('unread');
    expect(await store.unreadFiles(agents.unread)).toEqual({
      photo: { skipped: [proposal], error: null },
      widgets: { count: 1, updatedAt: expect.stringMatching(/^2026-12-01T08:00:00/), proposing: false, unstyled: true },
      trays: [{ name: 'radar', skipped: [], error: 'no es YAML válido' }],
      collections: [{ name: 'organizadores', skipped: [{ index: 0, reason: 'falta fase' }], error: null }],
      decisions: [{ recordId: 'redes-mala', reason: 'la pregunta es larga' }],
    });
    await setDecisionProblems(admin, orgId, []);
    expect((await store.unreadFiles(agents.unread)).decisions).toEqual([]);
  });

  it('an Órdago job is found by its agent and by its service account, any case', async () => {
    const jobs = supabaseJobStore(admin);
    expect(await jobs.job(agents.job)).toEqual({ project: 'ordago-test', region: 'europe-west1', name: 'agente-redes', identity });
    expect(await jobs.job(agents.busy)).toBeNull();
    expect(await jobs.agentByIdentity(identity.toUpperCase())).toMatchObject({ id: agents.job, orgId, runner: 'ordago_job' });
    expect(await jobs.agentByIdentity('nadie@ordago-test.iam.gserviceaccount.com')).toBeNull();
  });

  it('an agent on our runner holds one running run at a time; one without a nonce does not count', async () => {
    const jobs = supabaseJobStore(admin);
    const first = await jobs.startRun(run(orgId, agents.busy, { nonceHash: hashNonce('a') }));
    await expect(jobs.startRun(run(orgId, agents.busy, { nonceHash: hashNonce('b') }))).rejects.toBeInstanceOf(RunBusy);
    // An Órdago job's run carries no nonce, and the unique index leaves it alone.
    const legacy = await jobs.startRun(run(orgId, agents.busy));
    expect(await jobs.run(legacy)).toMatchObject({ state: 'running', nonceHash: null });

    expect(await jobs.finishRun(first, finished)).toBe(true);
    // A report sent twice closes nothing the second time.
    expect(await jobs.finishRun(first, { ...finished, state: 'failed' })).toBe(false);
    expect(await jobs.run(first)).toMatchObject({ state: 'done' });
    // Once it is closed the agent takes the next.
    const next = await jobs.startRun(run(orgId, agents.busy, { nonceHash: hashNonce('c') }));
    expect(await jobs.finishRun(next, { ...finished, headline: 'Cuadró noviembre.' })).toBe(true);
    const kept = await admin.from('agent_runs').select('id, headline').in('id', [first, next]).order('started_at');
    expect(kept.data?.map((r) => r.headline)).toEqual([null, 'Cuadró noviembre.']);
    expect(await jobs.finishRun(legacy, finished)).toBe(true);
  });

  it('a run keeps who answered the decisions that woke it: the person a browser hand-off asks', async () => {
    const jobs = supabaseJobStore(admin);
    const { data, error } = await admin.auth.admin.createUser({ email: `gema-${orgId.slice(0, 8)}@example.test`, email_confirm: true });
    if (error) throw error;
    try {
      const id = await jobs.startRun({ ...run(orgId, agents.chat), origin: 'answer', answeredBy: data.user.id });
      const row = check(await admin.from('agent_runs').select('requested_by, answered_by').eq('id', id).single());
      expect(row).toEqual({ requested_by: null, answered_by: data.user.id });
    } finally {
      await admin.auth.admin.deleteUser(data.user.id);
    }
  });

  it('a run’s spec goes out once, to its own nonce, while it runs', async () => {
    const jobs = supabaseJobStore(admin);
    const runner = supabaseRunnerStore(admin);
    const nonce = hashNonce('spec');
    const id = await jobs.startRun(run(orgId, agents.spec, { nonceHash: nonce }));
    expect(await runner.runningSince(agents.spec)).toEqual(expect.any(String));

    expect(await runner.claimSpec(id, hashNonce('otro'))).toBeNull();
    expect(await runner.claimSpec(id, nonce)).toMatchObject({ id, orgId, agentId: agents.spec, nonceHash: nonce, specFetched: true });
    expect(await runner.claimSpec(id, nonce)).toBeNull();

    expect(await jobs.finishRun(id, finished)).toBe(true);
    expect(await runner.runningSince(agents.spec)).toBeNull();
    // Closed, an unclaimed nonce opens nothing either.
    const late = await jobs.startRun(run(orgId, agents.spec, { nonceHash: hashNonce('late') }));
    expect(await jobs.finishRun(late, finished)).toBe(true);
    expect(await runner.claimSpec(late, hashNonce('late'))).toBeNull();
  });

  it('a run pauses and resumes only from the state it was read in', async () => {
    const jobs = supabaseJobStore(admin);
    const runner = supabaseRunnerStore(admin);
    const first = hashNonce('first');
    const paused = hashNonce('paused');
    const id = await jobs.startRun(run(orgId, agents.pause, { nonceHash: first }));
    expect(await runner.claimSpec(id, first)).not.toBeNull();
    const at = new Date(Date.now() + 60 * 60_000);

    // Not on another nonce, nor on another count of resumes.
    expect(await runner.pauseRun(id, { nonceHash: hashNonce('otro'), resumes: 0 }, { resumeAt: at, nonceHash: paused })).toBe(false);
    expect(await runner.pauseRun(id, { nonceHash: first, resumes: 1 }, { resumeAt: at, nonceHash: paused })).toBe(false);
    expect(await runner.pauseRun(id, { nonceHash: first, resumes: 0 }, { resumeAt: at, nonceHash: paused })).toBe(true);
    // The same pause, seen twice, moves nothing again.
    expect(await runner.pauseRun(id, { nonceHash: paused, resumes: 1 }, { resumeAt: at, nonceHash: hashNonce('x') })).toBe(false);

    const read = await jobs.run(id);
    expect(read).toMatchObject({ state: 'running', resumes: 1, nonceHash: paused, specFetched: false });
    expect(new Date(read!.resumeAt!).getTime()).toBe(at.getTime());
    // The old nonce opens nothing now.
    expect(await runner.claimSpec(id, first)).toBeNull();

    // Paused is not dead: the tick's sweep leaves it, the resume's lists it.
    const later = new Date(Date.now() + 24 * 60 * 60_000);
    expect((await jobs.staleRuns(later, later)).map((r) => r.id)).not.toContain(id);
    expect((await runner.pausedRuns()).map((r) => r.id)).toContain(id);

    const sooner = new Date(Date.now() + 5 * 60_000);
    await runner.waitUntil(id, sooner);
    expect(new Date((await jobs.run(id))!.resumeAt!).getTime()).toBe(sooner.getTime());

    // One tick claims the resume; another, on the same paused nonce, does not.
    const resumed = hashNonce('resumed');
    const deadlineAt = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    expect(await runner.claimResume(id, { nonceHash: hashNonce('otro') }, { nonceHash: resumed, deadlineAt })).toBe(false);
    expect(await runner.claimResume(id, { nonceHash: paused }, { nonceHash: resumed, deadlineAt })).toBe(true);
    expect(await runner.claimResume(id, { nonceHash: paused }, { nonceHash: hashNonce('y'), deadlineAt })).toBe(false);
    expect(await jobs.run(id)).toMatchObject({ resumeAt: null, nonceHash: resumed, specFetched: false, resumes: 1 });
    expect((await runner.pausedRuns()).map((r) => r.id)).not.toContain(id);

    // The resumed job fetches its spec once, with its new nonce.
    expect(await runner.claimSpec(id, resumed)).toMatchObject({ id, specFetched: true });
    // A second pause counts from what it reads now.
    expect(await runner.pauseRun(id, { nonceHash: resumed, resumes: 0 }, { resumeAt: at, nonceHash: paused })).toBe(false);
    expect(await runner.pauseRun(id, { nonceHash: resumed, resumes: 1 }, { resumeAt: at, nonceHash: paused })).toBe(true);
    expect((await jobs.run(id))?.resumes).toBe(2);

    // A paused run is not closed as it stands: the database refuses a finished run with a resume time
    // (agent_runs_paused_running), so whoever ends one claims its resume first, as resumeRun does when its
    // agent is gone. runner.test.ts's fake closes it anyway.
    await expect(jobs.finishRun(id, finished)).rejects.toMatchObject({ message: expect.stringContaining('agent_runs_paused_running') });
    expect(await runner.claimResume(id, { nonceHash: paused }, { nonceHash: paused, deadlineAt })).toBe(true);
    expect(await jobs.finishRun(id, finished)).toBe(true);
    // A closed run neither pauses nor resumes.
    expect(await runner.claimResume(id, { nonceHash: paused }, { nonceHash: resumed, deadlineAt })).toBe(false);
    expect(await runner.pauseRun(id, { nonceHash: paused, resumes: 2 }, { resumeAt: at, nonceHash: first })).toBe(false);
  });

  it('a run is stale past its own deadline, or without one past the cut-off', async () => {
    const jobs = supabaseJobStore(admin);
    const now = new Date();
    const past = new Date(now.getTime() - 60_000).toISOString();
    const future = new Date(now.getTime() + 60 * 60_000).toISOString();
    const expired = await jobs.startRun(run(orgId, agents.stale, { nonceHash: hashNonce('expired'), deadlineAt: past }));
    const running = await jobs.startRun(run(orgId, agents.stale, { deadlineAt: future }));
    const legacy = await jobs.startRun(run(orgId, agents.stale));

    const ids = async (before: Date) => (await jobs.staleRuns(before, now)).map((r) => r.id);
    // A cut-off before they started: only the one past its deadline.
    const early = await ids(new Date(now.getTime() - 60 * 60_000));
    expect(early).toContain(expired);
    expect(early).not.toContain(running);
    expect(early).not.toContain(legacy);
    // A cut-off after: the one without a deadline joins; the one with a future deadline still waits.
    const late = await ids(new Date(now.getTime() + 60_000));
    expect(late).toEqual(expect.arrayContaining([expired, legacy]));
    expect(late).not.toContain(running);

    for (const id of [expired, running, legacy]) expect(await jobs.finishRun(id, { ...finished, state: 'failed' })).toBe(true);
    expect(await ids(new Date(now.getTime() + 60_000))).not.toContain(expired);
  });

  it('a schedule fires once per tick, compared on the time read back', async () => {
    const runner = supabaseRunnerStore(admin);
    const scheduled = (await runner.scheduledAgents()).filter((a) => a.orgId === orgId);
    expect(scheduled.map((a) => a.id)).toEqual([agents.schedule]);
    expect(scheduled[0]).toMatchObject({ slug: 'cinco', schedule: '0 9 * * *', lastScheduledAt: null, isMain: false });

    const first = new Date('2026-11-29T09:00:00.123Z');
    expect(await runner.claimSchedule(agents.schedule, null, first)).toBe(true);
    expect(await runner.claimSchedule(agents.schedule, null, first)).toBe(false);

    // The value as the store reads it back (Postgres' own format, not toISOString) moves it once.
    const read = (await runner.runnerAgent(agents.schedule))!.lastScheduledAt!;
    expect(new Date(read).getTime()).toBe(first.getTime());
    const second = new Date('2026-11-30T09:00:00.456Z');
    expect(await runner.claimSchedule(agents.schedule, read, second)).toBe(true);
    expect(await runner.claimSchedule(agents.schedule, read, second)).toBe(false);
    // An agent off our runner is never claimed.
    expect(await runner.claimSchedule(agents.chat, null, first)).toBe(false);
  });

  it('a skipped fire is kept, and does not count as one of the day’s runs', async () => {
    const jobs = supabaseJobStore(admin);
    const runner = supabaseRunnerStore(admin);
    const since = new Date(Date.now() - 60_000);
    await runner.skipFire({ orgId, agentId: agents.schedule, reason: 'busy' });
    expect(await runner.scheduledRunsSince(agents.schedule, since)).toBe(0);
    const id = await jobs.startRun(run(orgId, agents.schedule, { nonceHash: hashNonce('fire'), origin: 'schedule' }));
    expect(await runner.scheduledRunsSince(agents.schedule, since)).toBe(1);
    expect(await jobs.finishRun(id, finished)).toBe(true);

    const past = await runner.pastRuns(orgId, agents.schedule, 10);
    expect(past.map((r) => r.state).sort()).toEqual(['done', 'skipped']);
  });

  it('extra runs: who fills, how many today, how its latest own run ended, and the account’s limits', async () => {
    const jobs = supabaseJobStore(admin);
    const spare = supabaseSpareStore(admin);
    // Only agents an owner opted in, on our runner; an agent off it with the flag set is not given.
    check(await admin.from('agents').update({ fills_spare: true }).eq('id', agents.chat));
    const filling = (await spare.fillingAgents()).filter((a) => a.orgId === orgId);
    expect(filling.map((a) => a.id)).toEqual([agents.fills]);

    const since = new Date(Date.now() - 60_000);
    expect(await spare.fillRunsSince(agents.fills, since)).toBe(0);
    expect(await spare.lastOwnRun(agents.fills, since)).toBeNull();
    // A person's run is neither an extra run nor its own work.
    const asked = await jobs.startRun(run(orgId, agents.fills, { nonceHash: hashNonce('asked') }));
    expect(await jobs.finishRun(asked, { ...finished, noteworthy: true })).toBe(true);
    expect(await spare.lastOwnRun(agents.fills, since)).toBeNull();

    const one = await jobs.startRun(run(orgId, agents.fills, { nonceHash: hashNonce('fill-1'), origin: 'fill' }));
    expect(await spare.fillRunsSince(agents.fills, since)).toBe(1);
    expect(await spare.lastOwnRun(agents.fills, since)).toBeNull(); // still running
    expect(await jobs.finishRun(one, { ...finished, noteworthy: true })).toBe(true);
    expect(await spare.lastOwnRun(agents.fills, since)).toEqual({ state: 'done', noteworthy: true, pushedWork: false });
    const two = await jobs.startRun(run(orgId, agents.fills, { nonceHash: hashNonce('fill-2'), origin: 'fill' }));
    expect(await jobs.finishRun(two, { ...finished, noteworthy: false })).toBe(true);
    expect(await spare.lastOwnRun(agents.fills, since)).toEqual({ state: 'done', noteworthy: false, pushedWork: false });
    // A quiet run that left work behind is stored as such.
    const three = await jobs.startRun(run(orgId, agents.fills, { nonceHash: hashNonce('fill-3'), origin: 'fill' }));
    expect(await jobs.finishRun(three, { ...finished, noteworthy: false, pushedWork: true })).toBe(true);
    expect(await spare.lastOwnRun(agents.fills, since)).toEqual({ state: 'done', noteworthy: false, pushedWork: true });
    expect(await spare.fillRunsSince(agents.fills, since)).toBe(3);
    // Only the first told people something; a file in the record alone (the third) is no change.
    expect(await spare.fillsChanged(agents.fills, since, 3)).toEqual([false, false, true]);
    const four = await jobs.startRun(run(orgId, agents.fills, { nonceHash: hashNonce('fill-4'), origin: 'fill' }));
    expect(await jobs.finishRun(four, { ...finished, pushedWork: true, pushedCode: true })).toBe(true);
    const five = await jobs.startRun(run(orgId, agents.fills, { nonceHash: hashNonce('fill-5'), origin: 'fill' }));
    expect(await jobs.finishRun(five, { ...finished, state: 'failed', noteworthy: true })).toBe(true);
    const six = await jobs.startRun(run(orgId, agents.fills, { nonceHash: hashNonce('fill-6'), origin: 'fill' }));
    expect(await jobs.finishRun(six, { ...finished, decisionsOpened: 1 })).toBe(true);
    expect(await spare.fillsChanged(agents.fills, since, 3)).toEqual([true, false, true]);
    expect(await spare.fillRunsSince(agents.fills, new Date(Date.now() + 60_000))).toBe(0);

    const connection = randomUUID();
    check(
      await admin.from('connections').insert({
        id: connection, org_id: orgId, kind: 'ai', provider: 'claude', method: 'subscription', hint: 'aaaa', connected_by_name: 'Ana',
        limits: { seven_day: { utilization: 0.36, resets_at: '2026-12-09T05:00:00.000Z', status: 'allowed' }, read_at: '2026-12-07T09:00:00.000Z' },
      }),
    );
    expect(await spare.connectionLimits(connection)).toEqual({
      sevenDay: { utilization: 0.36, resetsAt: '2026-12-09T05:00:00.000Z', status: 'allowed' },
      readAt: '2026-12-07T09:00:00.000Z',
    });
    expect(await spare.connectionLimits(randomUUID())).toBeNull();
  });

  it('only our runner’s agents are given to it', async () => {
    const runner = supabaseRunnerStore(admin);
    expect(await runner.runnerAgent(agents.busy)).toMatchObject({ id: agents.busy, slug: 'uno', task: 'Revisa el correo.', isMain: false, avisos: [] });
    check(await admin.from('agent_avisos').insert({ org_id: orgId, agent_id: agents.busy, key: 'correo-urgente', label: 'Correo urgente' }));
    expect((await runner.runnerAgent(agents.busy))?.avisos).toEqual([{ key: 'correo-urgente', label: 'Correo urgente' }]);
    expect(await runner.runnerAgent(agents.chat)).toBeNull();
    expect(await runner.runnerAgent(agents.job)).toBeNull();
    expect(await runner.agentBySlug(orgId, 'dos')).toEqual({ id: agents.spec, slug: 'dos' });
    expect(await runner.agentBySlug(orgId, 'nadie')).toBeNull();
  });
});
