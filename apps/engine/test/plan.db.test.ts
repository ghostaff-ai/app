// The plan's store against a real Postgres, skipped unless one is given; CI's database lane gives one
// (`pnpm test:db` against the local Supabase). plan.test.ts drives a fake of this store; this checks the
// tables keep what that fake assumes: a projection writes the rows the app reads (listPlan, as a member)
// and reads back what the next projection compares; an owner resolved again or a task given to another
// agent clears `agent_told_at`, one that keeps its agent keeps it; rows whose file went are deleted.

import { randomUUID } from 'node:crypto';
import { listPlan, listTaskEvidence } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTask, type PersonAuthor, projectPlan } from '../src/plan';
import { supabasePlanSourceStore, supabaseRecordStore } from '../src/recordStore';
import { asPersonFactory } from '../src/settings';
import { fakeRepo } from './fakeMemory';
import { accessToken, signIn } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the plan, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  let outsider: SupabaseClient;
  const orgId = randomUUID();
  const otherOrg = randomUUID();
  const dev = randomUUID();
  const mkt = randomUUID();
  const password = `pw-${randomUUID()}`;
  const users: string[] = [];
  let ana = '';

  const signIn = async (email: string) => {
    const token = await accessToken(url!, key!, email);
    return asPersonFactory(url!, key!)(token);
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const who of ['ana', 'carla']) {
      const { data, error } = await admin.auth.admin.createUser({ email: `plan-${who}-${orgId}@example.test`, password, email_confirm: true });
      if (error) throw error;
      users.push(data.user.id);
    }
    ana = users[0]!;
    for (const r of [
      await admin.from('organizations').insert([
        { id: orgId, slug: `pl-${orgId.slice(0, 8)}`, name: 'Plan' },
        { id: otherOrg, slug: `pl-${otherOrg.slice(0, 8)}`, name: 'Otra' },
      ]),
      await admin.from('memberships').insert([
        { org_id: orgId, user_id: ana, role: 'owner', display_name: 'Ana López' },
        { org_id: otherOrg, user_id: users[1], role: 'owner', display_name: 'Carla' },
      ]),
      await admin.from('agents').insert([
        { id: dev, org_id: orgId, name: 'Desarrollo', ghost: 'base', department: 'direccion', slug: 'desarrollo' },
        { id: mkt, org_id: orgId, name: 'Marketing', ghost: 'base', department: 'marketing', slug: 'marketing' },
      ]),
    ]) {
      if (r.error) throw r.error;
    }
    person = await signIn(`plan-ana-${orgId}@example.test`);
    outsider = await signIn(`plan-carla-${orgId}@example.test`);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().in('id', [orgId, otherOrg]);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  it('projects the files into what a member reads, and another organisation’s never does', async () => {
    const store = supabaseRecordStore(admin);
    const r = fakeRepo({
      'plan/hitos/android.yaml': 'titulo: Android en la tienda\nmes: 2026-12\npara: 2026-12-24\nnota: Va bien.\n',
      'plan/tareas/build.yaml': 'titulo: Build\nestado: en-marcha\nquien: { agente: desarrollo }\nhito: android\n',
      'plan/tareas/ficha.yaml':
        'titulo: Ficha\nestado: por-hacer\nquien: { persona: ana lopez }\npropuesta: true\nduda: No sé.\norigen: { tipo: trello, tarjeta: abc123, por: Ana López, fecha: 2026-12-18 }\n',
    });
    expect(await projectPlan(store, r.repo, orgId, 'x')).toEqual(['plan: 1 milestones and 2 tasks read, 0 gone']);

    const plan = await listPlan(person, orgId);
    expect(plan.milestones).toEqual([
      expect.objectContaining({ id: 'android', title: 'Android en la tienda', month: '2026-12', due: '2026-12-24', note: 'Va bien.', closed: false, proposal: false }),
    ]);
    expect(plan.tasks).toEqual([
      expect.objectContaining({ id: 'build', state: 'doing', owner: { kind: 'agent', agentId: dev, slug: 'desarrollo' }, milestone: 'android', agentToldAt: null }),
      expect.objectContaining({
        id: 'ficha',
        state: 'todo',
        owner: { kind: 'person', userId: ana, name: 'ana lopez' },
        proposal: true,
        doubt: 'No sé.',
        origin: { kind: 'trello', messageId: null, by: 'Ana López', date: '2026-12-18', card: 'abc123' },
      }),
    ]);
    expect(await listPlan(outsider, orgId)).toEqual({ milestones: [], tasks: [] });

    // What the next projection compares: the blobs, the owners as written and resolved, the Trello card.
    const files = await store.planFiles(orgId);
    expect(files.tasks).toEqual([
      { recordId: 'build', sha: expect.any(String), owner: { kind: 'agent', slug: 'desarrollo' }, agentId: dev, personId: null, milestone: 'android', card: null, source: null },
      { recordId: 'ficha', sha: expect.any(String), owner: { kind: 'person', name: 'ana lopez' }, agentId: null, personId: ana, milestone: null, card: 'abc123', source: null },
    ]);
    expect(await projectPlan(store, r.repo, orgId, 'x')).toEqual([]);
  });

  it('keeps a task told while its agent stays, and tells it again once it goes to another', async () => {
    const store = supabaseRecordStore(admin);
    const r = fakeRepo({ 'plan/tareas/build.yaml': 'titulo: Build\nestado: en-marcha\nquien: { agente: desarrollo }\n' });
    await projectPlan(store, r.repo, orgId, 'x');
    const told = '2026-12-18T10:00:00+00:00';
    const toldAt = async () => (await admin.from('plan_tasks').select('agent_told_at').eq('org_id', orgId).eq('record_id', 'build').single<{ agent_told_at: string | null }>()).data!.agent_told_at;
    await admin.from('plan_tasks').update({ agent_told_at: told }).eq('org_id', orgId).eq('record_id', 'build');

    r.state.files['plan/tareas/build.yaml'] = 'titulo: Build firmado\nestado: en-marcha\nquien: { agente: desarrollo }\n';
    await projectPlan(store, r.repo, orgId, 'x');
    expect(Date.parse((await toldAt())!)).toBe(Date.parse(told));

    r.state.files['plan/tareas/build.yaml'] = 'titulo: Build firmado\nestado: en-marcha\nquien: { agente: marketing }\n';
    await projectPlan(store, r.repo, orgId, 'x');
    expect(await toldAt()).toBeNull();
    expect((await listPlan(person, orgId)).tasks.find((t) => t.id === 'build')!.owner).toEqual({ kind: 'agent', agentId: mkt, slug: 'marketing' });
  });

  it('deletes the rows whose file went, and a person’s write is in the table on return', async () => {
    const store = supabaseRecordStore(admin);
    const r = fakeRepo({});
    await projectPlan(store, r.repo, orgId, 'x');
    expect(await listPlan(person, orgId)).toEqual({ milestones: [], tasks: [] });

    const author: PersonAuthor = { orgId, userId: ana, name: 'Ana López', mayGive: async () => true };
    const { id } = await createTask({ store }, r.repo, author, { title: 'Ficha de Google Play', owner: { kind: 'agent', agentId: dev } });
    expect((await listPlan(person, orgId)).tasks).toEqual([expect.objectContaining({ id, title: 'Ficha de Google Play', owner: { kind: 'agent', agentId: dev, slug: 'desarrollo' } })]);
    expect(await store.planMembers(orgId)).toEqual([{ userId: ana, name: 'Ana López' }]);
  });

  it('projects a mirrored task’s source, and a member sees it only once its source is shown, or once it is done', async () => {
    const store = supabaseRecordStore(admin);
    const fuente = (repo: string, plan: string, etapa: string) => `fuente: { repo: ${repo}, plan: ${plan}, etapa: ${etapa} }\n`;
    const r = fakeRepo({
      'plan/tareas/oculta.yaml': `titulo: Oculta\nestado: en-marcha\n${fuente('ghostaff-ai/app', 'oculta', 'ongoing')}`,
      'plan/tareas/en-marcha.yaml': `titulo: En marcha\nestado: en-marcha\n${fuente('ghostaff-ai/web', 'en-marcha', 'ongoing')}`,
      'plan/tareas/retirada.yaml': `titulo: Retirada\nestado: por-hacer\n${fuente('ghostaff-ai/web', 'retirada', 'retirado')}`,
      'plan/tareas/hecha.yaml': `titulo: Hecha\nestado: hecha\nhecha: 2026-12-20\n${fuente('ghostaff-ai/web', 'hecha', 'retirado')}`,
      'plan/tareas/a-mano.yaml': 'titulo: A mano\nestado: por-hacer\n',
    });
    const { error } = await admin.from('plan_sources').insert([
      { org_id: orgId, repo: 'ghostaff-ai/app', shown: false },
      { org_id: orgId, repo: 'ghostaff-ai/web', shown: true },
    ]);
    if (error) throw error;
    await projectPlan(store, r.repo, orgId, 'x');

    const files = (await store.planFiles(orgId)).tasks;
    expect(files.find((t) => t.recordId === 'oculta')!.source).toEqual({ repo: 'ghostaff-ai/app', plan: 'oculta', stage: 'ongoing' });
    expect(files.find((t) => t.recordId === 'a-mano')!.source).toBeNull();
    const seen = [
      ['a-mano', null],
      ['en-marcha', 'ongoing'],
      ['hecha', 'retirado'],
    ];
    // The member, the engine (service role, the agents' plan) and a member's own query all read the same.
    expect((await listPlan(person, orgId)).tasks.map((t) => [t.id, t.source?.stage ?? null])).toEqual(seen);
    expect((await listPlan(admin, orgId)).tasks.map((t) => [t.id, t.source?.stage ?? null])).toEqual(seen);
    const own = await person.from('plan_tasks').select('record_id').eq('org_id', orgId).order('record_id').returns<Array<{ record_id: string }>>();
    expect(own.error).toBeNull();
    expect(own.data!.map((t) => t.record_id)).toEqual(['a-mano', 'en-marcha', 'hecha']);

    // The tick's sources, and the head it mirrored.
    const sources = supabasePlanSourceStore(admin);
    const ours = async () => (await sources.sources()).filter((s) => s.orgId === orgId);
    // Roads not set yet, no evidence or mirror failed, and no commit walked.
    const settings = {
      branch: null,
      roads: null,
      roadsRefused: [],
      doneEnv: 'beta',
      evidenceFailures: 0,
      evidenceFailedAt: null,
      headBranch: null,
      walkStuckSha: null,
      walkStuckFailures: 0,
      mirrorFailures: 0,
      mirrorFailedAt: null,
    };
    expect(await ours()).toEqual([
      { orgId, repo: 'ghostaff-ai/app', plansDir: 'docs/plans', shown: false, headSha: null, ...settings },
      { orgId, repo: 'ghostaff-ai/web', plansDir: 'docs/plans', shown: true, headSha: null, ...settings },
    ]);
    await sources.mirrored(orgId, 'ghostaff-ai/web', 'abc123');
    expect((await ours()).map((s) => s.headSha)).toEqual([null, 'abc123']);
    const { data } = await admin
      .from('plan_sources')
      .select('mirrored_at, head_branch')
      .eq('org_id', orgId)
      .eq('repo', 'ghostaff-ai/web')
      .single<{ mirrored_at: string | null; head_branch: string | null }>();
    expect(data!.mirrored_at).not.toBeNull();
    // The branch is the evidence's to write, with its commits.
    expect(data!.head_branch).toBeNull();

    // The mirror's failures, kept and forgotten.
    await sources.saveMirrorFailures(orgId, 'ghostaff-ai/web', 2, '2026-12-25T10:00:00+00:00');
    expect((await ours()).map((s) => [s.mirrorFailures, s.mirrorFailedAt && Date.parse(s.mirrorFailedAt)])).toEqual([
      [0, null],
      [2, Date.parse('2026-12-25T10:00:00Z')],
    ]);
    // A failure without its time is refused.
    await expect(sources.saveMirrorFailures(orgId, 'ghostaff-ai/web', 1, null)).rejects.toMatchObject({ code: '23514' });
    await sources.saveMirrorFailures(orgId, 'ghostaff-ai/web', 0, null);
    expect((await ours()).map((s) => s.mirrorFailures)).toEqual([0, 0]);
  });

  it('gives a mirrored task the phase of its linked code: none, the branch until it all arrives, then the environment', async () => {
    const store = supabaseRecordStore(admin);
    const repo = 'ghostaff-ai/fases';
    const file = (plan: string) => `titulo: ${plan}\nestado: en-marcha\nfuente: { repo: ${repo}, plan: ${plan}, etapa: ongoing }\n`;
    const r = fakeRepo({ 'plan/tareas/en-beta.yaml': file('en-beta'), 'plan/tareas/pendiente.yaml': file('pendiente'), 'plan/tareas/sin-codigo.yaml': file('sin-codigo') });
    const source = await admin.from('plan_sources').insert({ org_id: orgId, repo, shown: true, head_branch: 'develop' });
    if (source.error) throw source.error;
    const commit = (sha: string, seq: number, plans: string[], reached_at: string | null) => ({
      org_id: orgId,
      repo,
      sha,
      seq,
      committed_at: '2026-12-22T10:00:00+00:00',
      author: 'Ana',
      message: `feat: ${sha}`,
      pr: seq,
      plans,
      reached_at,
    });
    const reached = '2026-12-22T11:00:00+00:00';
    const commits = await admin.from('code_commits').insert([commit('a1', 1, ['en-beta', 'pendiente'], reached), commit('b2', 2, ['pendiente'], null)]);
    if (commits.error) throw commits.error;
    const pull = (number: number, open: boolean) => ({ org_id: orgId, repo, number, title: `PR ${number}`, head_sha: 'x', plans: ['pendiente'], open, updated_at: reached });
    const pulls = await admin.from('code_pulls').insert([pull(3, false), pull(4, true)]);
    if (pulls.error) throw pulls.error;
    await projectPlan(store, r.repo, orgId, 'x');

    const phases = [
      ['en-beta', 'beta'],
      ['pendiente', 'develop'],
      ['sin-codigo', null],
    ];
    expect((await listPlan(person, orgId)).tasks.map((t) => [t.id, t.phase])).toEqual(phases);
    expect((await listPlan(admin, orgId)).tasks.map((t) => [t.id, t.phase])).toEqual(phases);

    // What the task's screen shows of that evidence, read as a member; nothing for another organisation's.
    const evidence = await listTaskEvidence(person, orgId, repo, 'pendiente');
    expect(evidence).toMatchObject({ branch: 'develop', doneEnv: 'beta' });
    expect(evidence.commits.map((c) => [c.sha, c.pr, c.reachedAt !== null])).toEqual([
      ['b2', 2, false],
      ['a1', 1, true],
    ]);
    expect(evidence.pulls.map((p) => [p.number, p.open])).toEqual([
      [4, true],
      [3, false],
    ]);
    expect(await listTaskEvidence(outsider, orgId, repo, 'pendiente')).toEqual({ commits: [], pulls: [], branch: null, doneEnv: 'beta' });
  });

  describe('one task per plan of a repo (plan_tasks_source_plan_once)', () => {
    const mirroring = (title: string) => `titulo: ${title}\nestado: en-marcha\nfuente: { repo: ghostaff-ai/app, plan: tablero, etapa: ongoing }\n`;
    const rows = async () =>
      (await admin.from('plan_tasks').select('record_id, title, source_plan').eq('org_id', orgId).order('record_id').returns<Array<{ record_id: string; title: string; source_plan: string | null }>>()).data;

    it('moves a mirrored task to the file it was renamed to', async () => {
      const store = supabaseRecordStore(admin);
      const r = fakeRepo({ 'plan/tareas/tablero.yaml': mirroring('Tablero') });
      await projectPlan(store, r.repo, orgId, 'x');
      r.state.files['plan/tareas/el-tablero.yaml'] = r.state.files['plan/tareas/tablero.yaml']!;
      delete r.state.files['plan/tareas/tablero.yaml'];
      expect(await projectPlan(store, r.repo, orgId, 'x')).toEqual(['plan: 0 milestones and 1 tasks read, 1 gone']);
      expect(await rows()).toEqual([{ record_id: 'el-tablero', title: 'Tablero', source_plan: 'tablero' }]);
    });

    it('reads one of two files that mirror the same plan, names the other, and goes on with the rest', async () => {
      const store = supabaseRecordStore(admin);
      const r = fakeRepo({ 'plan/tareas/tablero.yaml': mirroring('Tablero') });
      await projectPlan(store, r.repo, orgId, 'x');
      r.state.files['plan/tareas/a-tablero.yaml'] = mirroring('Otro tablero');
      r.state.files['plan/tareas/ficha.yaml'] = 'titulo: Ficha\nestado: por-hacer\n';
      expect(await projectPlan(store, r.repo, orgId, 'x')).toEqual([
        'plan: 0 milestones and 1 tasks read, 0 gone',
        'plan/tareas/a-tablero.yaml: not read (another task mirrors ghostaff-ai/app tablero)',
      ]);
      expect(await rows()).toEqual([
        { record_id: 'ficha', title: 'Ficha', source_plan: null },
        { record_id: 'tablero', title: 'Tablero', source_plan: 'tablero' },
      ]);
    });
  });
});
