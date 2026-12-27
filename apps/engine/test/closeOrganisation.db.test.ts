// An organisation that is closing, against a real Postgres (20261223671000_close_organisation.sql): the tick takes
// nothing of it, and on its day it is deleted whole, wherever the deletion is cut, and no other is touched. Skipped
// unless a database is given; CI's database lane gives one. Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// Storage, the vault, the record store and Google Cloud are stood in for here; with a whole local Supabase and a
// Forgejo (FORGEJO_TEST_URL) the last test deletes the real files and the real record.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyHash, supabaseAnswersStore } from '../src/answers';
import { supabaseBankStore } from '../src/banks';
import { supabaseBossWakeStore } from '../src/bossWakes';
import { supabaseRunWakeStore, supabaseWakeStore } from '../src/decisionWakes';
import { agentUsername, forgejoAdmin, recordRepoName } from '../src/forgejo';
import { supabaseGeneralPlanStore } from '../src/generalPlan';
import { supabaseInterviewStore } from '../src/interview';
import { supabaseRunnerStore, supabaseSpareStore } from '../src/jobsStore';
import { supabaseEpisodeCommentStore } from '../src/episodeComments';
import { supabaseEventWakeStore } from '../src/outsideEvents';
import { supabasePlanWakeStore } from '../src/planWakes';
import { type PurgeDeps, purgeClosed, supabasePurgeStore } from '../src/purge';
import { supabasePlanSourceStore, supabaseRecordStore } from '../src/recordStore';
import { supabaseRoutineStore } from '../src/routines';
import { agentSecretName, aiSecretName, MemoryVault } from '../src/vault';
import { supabaseVoiceNoteStore } from '../src/voiceNotes';
import { supabaseWaitStore } from '../src/waits';
import { supabaseMandateStore } from '../src/workProposals';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;
const forgejo = process.env.FORGEJO_TEST_URL;
const forgejoToken = process.env.FORGEJO_TEST_TOKEN;

// Every step of the tick: one that takes work of organisations is walked below; the rest say why they can't start any.
const WALKED = ['records', 'pushHooks', 'synced', 'started', 'filled', 'routines', 'interviews', 'decisionsWoken', 'tasksWoken', 'bossesWoken', 'answerRuns', 'approvedWork', 'wakeRuns', 'eventRuns', 'voiceNotes', 'digests', 'generalPlan', 'codePlans', 'bankConsents', 'lessons', 'episodeComments'];
const STARTS_NOTHING: Record<string, string> = {
  runTokensSwept: 'only deletes tokens',
  expired: 'closing ended every run',
  handoffs: 'only expires',
  emulatorsSwept: 'only deletes machines',
  transcriptsSwept: 'only deletes files',
  guidedSecretsSwept: 'only deletes secrets',
  resumed: 'a paused run is a running one: closing ended it',
  repliesRetried: 'closing ended every reply being written',
  loginsSwept: 'only deletes pending logins',
  connectionsLeft: 'only disconnects',
  connectionSecretsSwept: 'only deletes secrets',
  closedPurged: 'the deletion itself',
  accountsPurged: 'the deletion of accounts',
  leadsForgotten: 'only deletes',
  reportsTold: 'tells Ghostaff’s own space, never the closed one',
  reportsForgotten: 'only deletes',
  questionsHeld: 'goes by memberships: there are none',
  pushes: 'closing drops what was waiting, and nothing new is said',
  usage: 'counts, for Ghostaff',
};

describe.skipIf(!url || !key)('an organisation that is closing, on Postgres', () => {
  let admin: SupabaseClient;
  const people: string[] = [];
  const orgs: string[] = [];

  const must = async <T>(q: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> => {
    const { data, error } = await q;
    if (error) throw error;
    return data as NonNullable<T>;
  };
  const LONG_AGO = '2026-10-01T00:00:00Z';
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

  /** An organisation where every step of the tick has something to take. */
  const busyOrg = async () => {
    const org = randomUUID();
    const [boss, runner, helper, thread, asked, decided] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const [owner] = people;
    orgs.push(org);
    await must(admin.from('organizations').insert({ id: org, slug: `c-${org.slice(0, 8)}`, name: `Cierra ${org.slice(0, 4)}`, runs_between_answers: true }));
    await must(admin.from('memberships').insert({ org_id: org, user_id: owner, role: 'owner', display_name: 'Ana' }));
    const running = { runner: 'ghostaff', task: 'x', model: 'claude-x', tools: [], max_turns: 5, department: 'direccion', ghost: 'base', org_id: org };
    await must(admin.from('agents').insert([
      { ...running, id: boss, name: 'Jefa', slug: 'jefa', reports_to: owner, fills_spare: false },
      { ...running, id: runner, name: 'Trabaja', slug: 'trabaja', schedule: '0 8 * * *', fills_spare: true, wake_at: minutesAgo(5), wake_note: 'sigue', reports_to: owner },
    ]));
    await must(admin.from('agents').insert({ ...running, id: helper, name: 'Ayuda', slug: 'ayuda', reports_to_agent: boss }));
    await must(admin.from('agent_routines').insert({ org_id: org, agent_id: boss, title: 'r', instruction: 'x', kind: 'days', hour: 8, created_by: owner }));
    await must(admin.from('space_interviews').upsert({ org_id: org, status: 'offered', started_by: owner }));
    await must(admin.from('threads').insert({ id: thread, org_id: org, agent_id: helper, title: 'x' }));
    const said = { org_id: org, thread_id: thread, author_kind: 'agent', author_agent: helper, author_name: 'Ayuda', state: 'done' };
    await must(admin.from('messages').insert({ ...said, id: asked, parts: [{ type: 'text', text: '¿Sigo?\n\n<nivel>te_necesita</nivel>' }] }));
    await must(admin.from('messages').insert({
      org_id: org, thread_id: thread, author_kind: 'person', author_user: owner, author_name: 'Ana', created_at: minutesAgo(30), passed_on: false,
      parts: [{ type: 'voice', path: `${org}/${thread}/${randomUUID()}.m4a`, seconds: 3, transcription: 'pending' }],
    }));
    const general = await must(admin.from('threads').select('id').eq('org_id', org).eq('kind', 'general').maybeSingle());
    if (general) await must(admin.from('messages').insert({ org_id: org, thread_id: general.id, author_kind: 'person', author_user: owner, author_name: 'Ana', parts: [{ type: 'text', text: 'hola' }] }));
    const decision = { org_id: org, agent_id: runner, area: 'x', kind: 'decision', question: '¿?', context: 'x', proposed_by: 'x', created_on: '2026-12-01', answer: 'ok', answered_at: LONG_AGO, answered_by: owner, answered_by_name: 'Ana', written_back_at: LONG_AGO };
    await must(admin.from('decisions').insert([
      { ...decision, id: decided, record_id: 'd-run', source_path: 'por-decidir/d-run.yaml' },
      { ...decision, id: randomUUID(), record_id: 'd-chat', source_path: 'por-decidir/d-chat.yaml', origin_message: asked },
    ]));
    await must(admin.from('agent_mandates').insert({ decision_id: decided, agent_id: runner, org_id: org, brief: `haz ${org}`, source_path: 'x.md', source_quote: 'x' }));
    await must(admin.from('answers').insert({ org_id: org, agent_id: runner, source: 'decision', decision_id: decided, action: 'ok', answer: 'ok', answered_at: new Date().toISOString(), answered_by: owner, answered_by_name: 'Ana', note: 'mejor en rojo' }));
    await must(admin.from('plan_sources').insert({ org_id: org, repo: 'ghostaff-ai/app' }));
    const evidence = { org_id: org, repo: 'ghostaff-ai/app' };
    await must(admin.from('code_commits').insert({ ...evidence, sha: 'c1', seq: 1, committed_at: LONG_AGO, author: 'Ana', message: 'x' }));
    await must(admin.from('code_pulls').insert({ ...evidence, number: 1, title: 'x', head_sha: 'h', plans: ['t-1'], open: true, updated_at: LONG_AGO }));
    await must(admin.from('code_roads').insert({ ...evidence, road: 'web', sha: 'c1', seq: 1, run_id: 1, run_at: LONG_AGO }));
    await must(admin.from('plan_tasks').insert({ org_id: org, record_id: 't-1', title: 't', state: 'todo', sha: 's', owner_kind: 'agent', owner_name: 'Trabaja', agent_id: runner, updated_at: LONG_AGO }));
    await must(admin.from('outside_events').insert({ org_id: org, agent_id: runner, event: 'e-1', words: 'x', sender: 'x', created_at: minutesAgo(60) }));
    await must(admin.from('answer_keys').insert({ org_id: org, name: 'k', scope: ['decisions'], key_hash: keyHash(`gak_${org}`) }));
    await must(admin.from('lesson_reviews').insert({ org_id: org, agent_id: runner, person_id: owner, message_id: null, answer_id: (await must(admin.from('answers').select('id').eq('decision_id', decided).single())).id }));
    await must(admin.from('general_digests').insert({ org_id: org, day: '2026-11-30', summary: 'Se acordó pintar.', through_message: asked }));
    const [program, episode, comment] = [randomUUID(), randomUUID(), randomUUID()];
    await must(admin.from('programs').insert({ id: program, org_id: org, agent_id: helper, key: 'la mesa', name: 'La Mesa' }));
    await must(admin.from('episodes').insert({ id: episode, org_id: org, program_id: program, agent_id: helper, number: 1, title: 'x', published_on: '2026-12-01', summary: 'x', audios: [{ lang: 'es', path: `${org}/${thread}/es.mp3`, mediaType: 'audio/mpeg' }] }));
    const commented = { org_id: org, episode_id: episode, created_at: minutesAgo(5) };
    await must(admin.from('episode_comments').insert({ ...commented, id: comment, author_kind: 'person', author_user: owner, author_name: 'Ana', body: '@Ayuda ¿y esto?' }));
    await must(admin.from('episode_comments').insert({ ...commented, author_kind: 'agent', author_agent: helper, author_name: 'Ayuda', parent_id: comment, answers: comment, state: 'working' }));
    const bank = await must(admin.from('connections').insert({ org_id: org, kind: 'account', provider: 'banco', method: 'psd2', hint: 'CaixaBank', connected_by: owner, connected_by_name: 'Ana', settings: { name: 'CaixaBank', validUntil: '2026-10-10T00:00:00Z' } }).select('id').single());
    return { org, runner, helper, thread, bank: bank.id as string };
  };
  /** Closed as of 40 days ago: past its day. The one way in that a service key has. */
  const close = async (org: string) => {
    expect(await must(admin.rpc('close_again_after_restore', { target_org: org, closed: new Date(Date.now() - 40 * 86_400_000).toISOString() }))).toBe(true);
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `close-${randomUUID()}@example.test`, email_confirm: true });
    if (error) throw error;
    people.push(data.user.id);
  });
  afterAll(async () => {
    for (const id of orgs) await admin.from('organizations').delete().eq('id', id);
    for (const id of people) await admin.auth.admin.deleteUser(id);
  });

  it('knows every step of the tick', () => {
    const src = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
    const tick = src.slice(src.indexOf('runTick({'), src.indexOf('\n    }),', src.indexOf('runTick({')));
    const steps = [...tick.matchAll(/^ {6}(\w+): \{/gm)].map((m) => m[1]!);
    expect(steps.length).toBeGreaterThan(30);
    expect(steps.filter((s) => !WALKED.includes(s) && !(s in STARTS_NOTHING)), 'say above whether it takes work of an organisation, and walk it').toEqual([]);
    expect([...WALKED, ...Object.keys(STARTS_NOTHING)].filter((s) => !steps.includes(s)), 'gone from the tick').toEqual([]);
  });

  /** What each step of the tick would take now, by organisation, of these two. */
  const walk = (open: { org: string }, other: { org: string }) => {
    const now = new Date();
    const day = 86_400_000;
    const takes: Record<string, () => Promise<string[]>> = {
      scheduled: async () => (await supabaseRunnerStore(admin).scheduledAgents()).map((a) => a.orgId),
      spare: async () => (await supabaseSpareStore(admin).fillingAgents()).map((a) => a.orgId),
      routines: async () => (await supabaseRoutineStore(admin).liveRoutines()).map((r) => r.orgId),
      interviews: async () => (await supabaseInterviewStore(admin).live()).map((i) => i.orgId),
      decisionsWoken: async () => orgsOf('decisions', (await supabaseWakeStore(admin).due(1000)).map((d) => d.id)),
      answerRuns: async () => orgsOf('decisions', (await supabaseRunWakeStore(admin).due(1000)).map((d) => d.id)),
      tasksWoken: async () => (await supabasePlanWakeStore(admin).due(1000)).map((t) => t.orgId),
      bossesWoken: async () => (await must(admin.rpc('boss_wakes_due', { max_rows: 1000 })) as { org_id: string }[]).map((r) => r.org_id),
      approvedWork: async () => (await must(admin.rpc('approved_agent_work')) as { org_id: string }[]).map((r) => r.org_id),
      wakeRuns: async () => orgsOf('agents', (await supabaseWaitStore(admin).due(now, 1000)).map((w) => w.agentId)),
      eventRuns: async () => orgsOf('outside_events', (await supabaseEventWakeStore(admin).due(1000)).map((e) => e.id)),
      voiceNotes: async () => orgsOf('messages', (await supabaseVoiceNoteStore(admin).leftBehind(new Date(now.getTime() - day), now, 1000)).map((m) => m.id)),
      digests: async () => (await must(admin.rpc('general_digests_due', { since: new Date(now.getTime() - day).toISOString(), until: new Date(now.getTime() + day).toISOString() })) as { org_id: string }[]).map((r) => r.org_id),
      generalPlan: async () => (await supabaseGeneralPlanStore(admin).due('2026-11-01', 1000)).map((d) => d.orgId),
      codePlans: async () => (await supabasePlanSourceStore(admin).sources()).map((s) => s.orgId),
      bankConsents: async () => (await supabaseBankStore(admin).expiring(now.toISOString())).map((b) => b.orgId),
      records: async () => (await supabaseRecordStore(admin).orgsWithoutRecord()).map((o) => o.id),
      lessons: async () => {
        await admin.from('answers').update({ answered_at: minutesAgo(60) }).in('org_id', [open.org, other.org]);
        return (await must(admin.rpc('queue_lesson_reviews', { only_orgs: [open.org, other.org] })) as { org_id: string }[]).map((r) => r.org_id);
      },
      episodeComments: async () => orgsOf('episode_comments', await supabaseEpisodeCommentStore(admin).overdue()),
      readKeys: async () => (await Promise.all([open, other].map(async (o) => (await supabaseAnswersStore(admin).keyByHash(keyHash(`gak_${o.org}`)))?.orgId))).filter((o): o is string => !!o),
    };
    const orgsOf = async (table: string, ids: string[]) => {
      const mine = await must(admin.from(table).select('id, org_id').in('org_id', [open.org, other.org]));
      return (mine as { id: string; org_id: string }[]).filter((r) => ids.includes(r.id)).map((r) => r.org_id);
    };
    const ours = async (take: () => Promise<string[]>) => [...new Set(await take())].filter((o) => o === open.org || o === other.org).sort();
    return { takes, ours };
  };

  it('gives the tick nothing to do, nor whoever calls from outside', async () => {
    const open = await busyOrg();
    const closing = await busyOrg();
    const { takes, ours } = walk(open, closing);

    // Both have something for every step, or finding nothing afterwards would prove nothing.
    for (const [name, take] of Object.entries(takes)) expect(await ours(take), `${name}, before`).toEqual([open.org, closing.org].sort());
    await close(closing.org);
    for (const [name, take] of Object.entries(takes)) expect(await ours(take), name).toEqual([open.org]);

    // Its events go to nobody either, and the other's do.
    await must(admin.rpc('hand_over_outside_events'));
    const left = await must(admin.from('outside_events').select('org_id, handed_at').in('org_id', [open.org, closing.org]));
    expect(left.find((e) => e.org_id === closing.org)?.handed_at).toBeNull();
    expect(left.find((e) => e.org_id === open.org)?.handed_at).not.toBeNull();

    // With a record: neither the sync, the push hooks nor a push from GitHub reach it.
    for (const o of [open.org, closing.org]) await must(admin.from('organizations').update({ record_host: 'ghostaff', record_repo: `records/${o}` }).eq('id', o));
    const store = supabaseRecordStore(admin);
    expect(await ours(async () => (await store.orgsWithRecord()).map((o) => o.id))).toEqual([open.org]);
    expect(await store.orgsOfRecord('ghostaff', `records/${closing.org}`)).toEqual([]);
  });

  it('nor for a space where everybody took back their permission for the AI, but for what no AI sees', async () => {
    const open = await busyOrg();
    const stopped = await busyOrg();
    // Somebody never asked is in the first; in the other there is only who took it back.
    const [owner] = people;
    const { data, error } = await admin.auth.admin.createUser({ email: `stays-${randomUUID()}@example.test`, email_confirm: true });
    if (error) throw error;
    people.push(data.user.id);
    await must(admin.from('memberships').insert({ org_id: open.org, user_id: data.user.id, role: 'member', display_name: 'Bea' }));
    const { takes, ours } = walk(open, stopped);
    for (const [name, take] of Object.entries(takes)) expect(await ours(take), `${name}, before`).toEqual([open.org, stopped.org].sort());

    await must(admin.from('ai_consents').insert({ user_id: owner, version: 0, withdrawn_at: new Date().toISOString() }));
    try {
      // Its bank's date, its record, its code's plans and what an outside system reads with its key: none goes to an AI.
      const GOES_ON = ['bankConsents', 'records', 'codePlans', 'readKeys'];
      for (const [name, take] of Object.entries(takes)) expect(await ours(take), name).toEqual(GOES_ON.includes(name) ? [open.org, stopped.org].sort() : [open.org]);
    } finally {
      await must(admin.from('ai_consents').delete().eq('user_id', owner));
    }
  });

  it('lets nothing start while it is closing, whoever got there first', async () => {
    // Each pair races; either the run was there and ended with the rest, or it was refused.
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        const id = randomUUID();
        const agent = randomUUID();
        orgs.push(id);
        await must(admin.from('organizations').insert({ id, slug: `r-${id.slice(0, 8)}`, name: 'Carrera' }));
        await must(admin.from('agents').insert({ id: agent, org_id: id, name: 'a', ghost: 'base', department: 'direccion' }));
        await Promise.allSettled([must(admin.from('agent_runs').insert({ org_id: id, agent_id: agent, state: 'running', origin: 'schedule' })), close(id)]);
        expect(await must(admin.from('agent_runs').select('id').eq('org_id', id).eq('state', 'running'))).toEqual([]);
      }),
    );
  });

  describe('its deletion', () => {
    // Each test deletes only its own: none is left due for the next.
    beforeEach(async () => {
      for (const id of orgs.splice(0)) await admin.from('organizations').delete().eq('id', id);
      vi.restoreAllMocks();
    });
    /** Its slip free again, as 15 minutes later. */
    const later = async (org: string) => void (await must(admin.from('organisation_closings').update({ leased_until: null }).eq('org_id', org).select('id')));
    /** Everything outside the database, as it would be: of the organisation, and of another. */
    const world = async (org: string, other: string) => {
      const vault = new MemoryVault();
      for (const o of [org, other]) {
        await vault.put(aiSecretName(o, randomUUID()), 'k', {});
        await vault.put(agentSecretName(o, 'WEB'), 'k', {});
      }
      const files = [org, other].flatMap((o) => [
        { bucket: 'documents', name: `${o}/t/m/a.pdf` },
        { bucket: 'avatars', name: `orgs/${o}/logo.png` },
      ]);
      const cloud = [org, other];
      const records = [org, other];
      const usage = [org, other];
      const slips: string[] = [];
      const real = supabasePurgeStore(admin);
      const deps: PurgeDeps = {
        store: {
          ...real,
          // Other tests' organisations, on a shared database, are not ours to delete.
          begin: async () => {
            const due = await must(admin.from('organizations').select('id').lte('closes_on', new Date().toISOString()));
            if ((due as { id: string }[]).some((o) => !orgs.includes(o.id))) throw new Error('an organisation that isn’t this test’s is due here');
            return real.begin();
          },
          files: async (o) => files.filter((f) => f.name.includes(o)),
          removeFiles: async (bucket, names) => {
            for (const n of names) files.splice(files.findIndex((f) => f.bucket === bucket && f.name === n), 1);
          },
        },
        keepSlip: async (s) => void slips.push(s.orgId),
        vault,
        disconnect: vi.fn(async (c) => void (await must(admin.from('connections').delete().eq('id', c.id)))),
        removeRecord: async (o) => (records.includes(o) ? records.splice(records.indexOf(o), 1).length : 0),
        removeCloudAccounts: async (o) => (cloud.includes(o) ? cloud.splice(cloud.indexOf(o), 1).length : 0),
        forgetUsage: async (o) => void (usage.includes(o) && usage.splice(usage.indexOf(o), 1)),
      };
      const left = (o: string) => ({
        secrets: [...vault.secrets.keys()].filter((n) => n.includes(o)).length,
        files: files.filter((f) => f.name.includes(o)).length,
        elsewhere: [cloud, records, usage].filter((l) => l.includes(o)).length,
      });
      return { deps, left, slips };
    };
    const rowsOf = async (org: string) => (await must(admin.from('organizations').select('id').eq('id', org))).length;
    const WHOLE = { secrets: 2, files: 2, elsewhere: 3 };
    const NOTHING = { secrets: 0, files: 0, elsewhere: 0 };

    it('deletes it whole, and nothing of another that is closing, open, or not yet due', async () => {
      const { org } = await busyOrg();
      const other = await busyOrg();
      await close(org);
      const { deps, left, slips } = await world(org, other.org);
      expect(await purgeClosed(deps)).toBe(1);
      expect([await rowsOf(org), left(org)]).toEqual([0, NOTHING]);
      expect([await rowsOf(other.org), left(other.org)]).toEqual([1, WHOLE]);
      expect(slips).toEqual([org]);
      const [slip] = await must(admin.from('organisation_closings').select('finished_at, counts').eq('org_id', org));
      expect(slip!.finished_at).not.toBeNull();
      expect(slip!.counts).toMatchObject({ accounts: 1, secrets: 2, files: 2, recordUsers: 1, cloudAccounts: 1 });
      expect(await purgeClosed(deps)).toBe(0);
    });

    it('deletes nothing before its day, nor one open again', async () => {
      const { org } = await busyOrg();
      await close(org);
      const { deps, left } = await world(org, randomUUID());
      await must(admin.from('organizations').update({ closes_on: new Date(Date.now() + 60_000).toISOString() }).eq('id', org));
      expect(await purgeClosed(deps)).toBe(0);
      await must(admin.from('organizations').update({ closes_on: null }).eq('id', org));
      expect(await purgeClosed(deps)).toBe(0);
      expect([await rowsOf(org), left(org)]).toEqual([1, WHOLE]);
    });

    it('stops at the next step when it no longer stands', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { org } = await busyOrg();
      await close(org);
      const { deps, left } = await world(org, randomUUID());
      const keep = deps.keepSlip;
      deps.keepSlip = async (s) => {
        await keep(s);
        await must(admin.from('organizations').update({ closes_on: new Date(Date.now() + 60_000).toISOString() }).eq('id', org));
      };
      expect(await purgeClosed(deps)).toBe(0);
      expect([await rowsOf(org), left(org)]).toEqual([1, WHOLE]);
    });

    it('cut at any step, is finished by the next tick, its row the last to go', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const cuts: ((d: PurgeDeps) => void)[] = [
        (d) => (d.keepSlip = vi.fn(d.keepSlip).mockRejectedValueOnce(new Error('cut'))),
        (d) => (d.vault = { namesOf: (o) => new2.namesOf(o), remove: vi.fn((n: string) => new2.remove(n)).mockRejectedValueOnce(new Error('cut')) }),
        (d) => (d.store.removeFiles = vi.fn(d.store.removeFiles).mockRejectedValueOnce(new Error('cut'))),
        (d) => (d.removeRecord = vi.fn(d.removeRecord!).mockRejectedValueOnce(new Error('cut'))),
        (d) => (d.removeCloudAccounts = vi.fn(d.removeCloudAccounts!).mockRejectedValueOnce(new Error('cut'))),
        (d) => (d.forgetUsage = vi.fn(d.forgetUsage!).mockRejectedValueOnce(new Error('cut'))),
        (d) => (d.store.finish = vi.fn(d.store.finish).mockRejectedValueOnce(new Error('cut'))),
      ];
      let new2: PurgeDeps['vault'];
      for (const [i, cut] of cuts.entries()) {
        const org = randomUUID();
        orgs.push(org);
        await must(admin.from('organizations').insert({ id: org, slug: `c-${org.slice(0, 8)}`, name: 'Corte' }));
        await close(org);
        const { deps, left } = await world(org, randomUUID());
        new2 = deps.vault;
        cut(deps);
        expect(await purgeClosed(deps), `cut ${i}`).toBe(0);
        expect(await rowsOf(org), `cut ${i}`).toBe(1);
        expect(await purgeClosed(deps), `cut ${i}, at once`).toBe(0);
        await later(org);
        expect(await purgeClosed(deps), `after cut ${i}`).toBe(1);
        expect([await rowsOf(org), left(org)], `after cut ${i}`).toEqual([0, NOTHING]);
        const [slip] = await must(admin.from('organisation_closings').select('counts').eq('org_id', org));
        // Over both tries.
        expect(slip!.counts, `after cut ${i}`).toMatchObject({ files: 2, recordUsers: 1, cloudAccounts: 1 });
      }
    });

    it('is one tick’s at a time, and one that fails lets the others by', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const [first, second] = [await busyOrg(), await busyOrg()];
      await close(first.org);
      await close(second.org);
      const { deps } = await world(first.org, second.org);
      const { removeRecord } = deps;
      deps.removeRecord = async (o) => {
        if (o === first.org) throw new Error('down');
        return removeRecord(o);
      };
      // Two ticks at once: neither takes the other's.
      const done = await Promise.all([purgeClosed(deps), purgeClosed(deps)]);
      expect(done[0]! + done[1]!).toBe(1);
      expect([await rowsOf(first.org), await rowsOf(second.org)]).toEqual([1, 0]);
      expect(deps.disconnect).toHaveBeenCalledTimes(2);
    });

    it('goes on when an account can’t be revoked: its secret goes all the same', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { org } = await busyOrg();
      await close(org);
      const { deps, left } = await world(org, randomUUID());
      deps.disconnect = async () => {
        throw new Error('the bank is down');
      };
      expect(await purgeClosed(deps)).toBe(1);
      expect([await rowsOf(org), left(org)]).toEqual([0, NOTHING]);
    });

    it('refuses a file that isn’t its own, and keeps its row while one is left', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { org } = await busyOrg();
      await close(org);
      const { deps } = await world(org, randomUUID());
      const { files } = deps.store;
      const removeFiles = vi.fn(async () => {});
      deps.store.removeFiles = removeFiles;
      deps.store.files = async () => [{ bucket: 'documents', name: `${randomUUID()}/t/m/a.pdf` }];
      expect(await purgeClosed(deps)).toBe(0);
      expect(removeFiles).not.toHaveBeenCalled();
      deps.store.files = files;
      await later(org);
      expect(await purgeClosed(deps)).toBe(0);
      expect(await rowsOf(org)).toBe(1);
    });

    it.skipIf(!forgejo || !forgejoToken)('deletes the real files, record and agents’ users, and leaves another’s', async () => {
      const [a, b] = [await busyOrg(), await busyOrg()];
      const f = forgejoAdmin({ url: forgejo!, adminToken: forgejoToken!, adminUser: 'ghostaff' });
      await f.ensureOwner();
      for (const o of [a, b]) {
        await f.ensureRecord(recordRepoName(o.org), [{ path: 'AGENTS.md', content: 'x\n' }], '#!/bin/sh\nexit 0\n');
        // The second is of an agent that is no longer in the database.
        for (const agent of [o.runner, randomUUID()]) await f.ensureAgentUser(agentUsername(agent), recordRepoName(o.org));
        for (const n of ['a', 'b', 'c']) {
          const up = await admin.storage.from('documents').upload(`${o.org}/${o.thread}/m/${n}.txt`, new TextEncoder().encode(n), { contentType: 'text/plain' });
          if (up.error) throw up.error;
        }
      }
      await close(a.org);
      const { deps } = await world(a.org, b.org);
      const real = supabasePurgeStore(admin);
      deps.store.files = real.files;
      deps.store.removeFiles = real.removeFiles;
      deps.removeRecord = (o) => f.removeRecord(o);
      const before = (await f.agentUsers()).length;
      expect(await purgeClosed(deps)).toBe(1);
      expect(await rowsOf(a.org)).toBe(0);
      expect(await real.files(a.org)).toEqual([]);
      expect(await real.files(b.org)).toHaveLength(3);
      expect(before - (await f.agentUsers()).length).toBe(2);
      const repo = async (o: string) => (await fetch(`${forgejo}/api/v1/repos/${recordRepoName(o)}`, { headers: { Authorization: `token ${forgejoToken}` } })).status;
      expect([await repo(a.org), await repo(b.org)]).toEqual([404, 200]);
      expect(await f.removeRecord(a.org)).toBe(0);
      await real.removeFiles('documents', ['a', 'b', 'c'].map((n) => `${b.org}/${b.thread}/m/${n}.txt`));
    });
  });
});
