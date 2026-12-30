import type { SupabaseClient } from '@supabase/supabase-js';
import type { Routine } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { ASK_TOOL, type AskStore } from '../src/accountAsks';
import type { ChatAgent, ChatDeps, ChatStore, ChatThreadHead, ModelTurn, Writer } from '../src/chat';
import { DECISION_TOOL, type DecisionOpener } from '../src/decisionAsks';
import { BRING_TOOL, DEEP_TOOL, RUNS_TOOL } from '../src/delegation';
import type { AgentJob, JobDeps, JobStore, RunRecord } from '../src/jobs';
import { lanesOf, type RoutineStore, startRoutines } from '../src/routines';
import { composePrompt, type RunnerAgent, type RunnerStore } from '../src/runner';
import { type PastProposal, type TeamReport, type TeamStore } from '../src/teamReview';
import { type AgentTools, NO_TOOLS } from '../src/tools';
import { aiSecretName, MemoryVault } from '../src/vault';
import { answers } from './answers';

type WriterRequest = Parameters<Writer>[0];

const ORG = '10000000-0000-0000-0000-000000000001';
const FINANZAS = '20000000-0000-0000-0000-000000000002';
const LEGAL = '20000000-0000-0000-0000-000000000003';
const DIRECCION = '20000000-0000-0000-0000-000000000004';
const BEA = '00000000-0000-0000-0000-00000000000b';
const direccion: ChatAgent = { id: DIRECCION, orgId: ORG, name: 'Dirección', ghost: 'secretaria', department: 'direccion', isMain: true, runner: 'chat' };
const finanzas: ChatAgent = { id: FINANZAS, orgId: ORG, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas', runner: 'chat' };
const legal: ChatAgent = { id: LEGAL, orgId: ORG, name: 'Legal', ghost: 'base', department: 'legal', runner: 'ghostaff' };
const legalOnRunner: RunnerAgent = {
  id: LEGAL,
  orgId: ORG,
  slug: 'legal',
  name: 'Legal',
  description: null,
  task: 'Revisa la ley.',
  taskInRecord: false,
  repos: [],
  secrets: {},
  model: 'm',
  tools: [],
  maxTurns: 10,
  schedule: null,
  lastScheduledAt: null,
  readsOrgRuns: false,
  isMain: false,
  timeoutSeconds: 3600,
  size: 'standard',
  maxRunsPerDay: null,
  ci: null,
  browser: false,
  emulator: false,
  recordPaths: null,
  companyPaths: [],
  googleAccess: 'off',
};

// Tuesday 24 November 2026 10:00 in Madrid; a Friday-at-9 routine last fired a week ago.
const lastWeek = '2026-11-20T08:00:00.000Z';
const friday9 = new Date('2026-11-27T08:00:00Z');

const routine = (over: Partial<Routine> = {}): Routine => ({
  id: '50000000-0000-0000-0000-000000000001',
  orgId: ORG,
  agentId: FINANZAS,
  createdBy: BEA,
  title: 'Ventas',
  instruction: 'Mándame el resumen de ventas de la semana',
  kind: 'days',
  weekdays: [5],
  monthDay: null,
  hour: 9,
  minute: 0,
  timezone: 'Europe/Madrid',
  paused: false,
  pausedReason: null,
  checkIn: null,
  duty: null,
  lastFiredAt: lastWeek,
  createdAt: lastWeek,
  ...over,
});

function setup(
  opts: {
    routines?: Routine[];
    says?: string;
    creator?: { name: string } | null;
    busy?: boolean;
    orgReader?: SupabaseClient;
    /** What the model does before it answers: a tool call, through the writer as the real one runs it. */
    act?: (req: WriterRequest) => Promise<void>;
    /** The organisation's connected accounts' tools. */
    tools?: AgentTools;
    /** Dirección's reviews' store. */
    team?: TeamStore;
  } = {},
) {
  const routines = new Map((opts.routines ?? [routine()]).map((r) => [r.id, { ...r }]));
  const replies: Array<{ id: string; routineId?: string; thread: string }> = [];
  const updates: Array<{ id: string; text?: string; state?: string }> = [];
  const deleted: string[] = [];
  const notices: string[] = [];
  const paused: string[] = [];
  const asked: Array<{ system: string; messages: ModelTurn[]; tools: string[] }> = [];
  const runs = new Map<string, RunRecord & { summary?: string | null; noteworthy?: boolean }>();
  const launched: Array<Record<string, string>> = [];
  const proposed: Array<Parameters<ChatStore['proposeAction']>[0]> = [];

  const chat: ChatStore = {
    levelFor: async () => 'talk',
    threadLevelFor: async () => 'talk',
    thread: async () => null,
    agent: async (id) => (id === FINANZAS ? finanzas : id === LEGAL ? legal : id === DIRECCION ? direccion : null),
    orgAgents: async () => [finanzas, legal, direccion],
    org: async () => ({ name: 'Panadería', kind: 'company' as const, previewConnectors: [] }),
    memberNames: async () => ['Bea', 'Ana'],
    recentMessages: async () => [],
    conversation: async () => ({ summary: null, messages: [] }),
    saveSummary: async () => true,
    searchMessages: async () => [],
    startReply: async (thread: ChatThreadHead, _a, _s, o) => {
      if (opts.busy) return null;
      const id = `reply-${replies.length + 1}`;
      replies.push({ id, routineId: o?.routineId, thread: thread.id });
      return id;
    },
    updateReply: async (id, patch) => {
      updates.push({ id, ...patch });
    },
    passToAgent: async () => null,
    deleteMessage: async (id) => {
      deleted.push(id);
    },
    touchThread: async () => {},
    agentChat: async (agentId) => `chat-${agentId}`,
    // A Claude subscription: our runner needs one, and the chat turns use it too.
    aiAccounts: async () => [{ id: 'sub-1', provider: 'claude' }],
    recordAiUse: async () => {},
    proposeAction: async (a) => {
      proposed.push(a);
      return `action-${proposed.length}`;
    },
  };
  const chatDeps: ChatDeps = {
    chat,
    writerFor: async () => async (req) => {
      asked.push({ system: req.system, messages: req.messages, tools: req.tools.specs.map((t) => t.name) });
      if (opts.act) await opts.act(req);
      req.onText(opts.says ?? 'Esta semana: 1.200 € en ventas.');
    },
    toolsFor: async () => opts.tools ?? NO_TOOLS,
    asPerson: () => {
      throw new Error('a routine reads as nobody');
    },
    orgReader: opts.orgReader,
    team: opts.team,
  };
  const jobs: JobStore = {
    job: async () => null,
    agentByIdentity: async () => null,
    startRun: async (r) => {
      const id = `run-${runs.size + 1}`;
      runs.set(id, { id, state: 'running', ...r });
      return id;
    },
    run: async (id) => runs.get(id) ?? null,
    finishRun: async (id, p) => {
      const r = runs.get(id)!;
      if (r.state !== 'running') return false;
      Object.assign(r, p);
      return true;
    },
    staleRuns: async () => [],
    postToAgentChat: async () => 'm',
    attachDecisions: async () => true,
    postInThread: async () => 'm',
  };
  const vault = new MemoryVault();
  void vault.put(aiSecretName(ORG, 'sub-1'), 'sk-ant-oat-1', {});
  const runnerJob: AgentJob = { project: 'p', region: 'europe-west1', name: 'agent-runner', identity: 'runner@p.iam.gserviceaccount.com' };
  const jobDeps: JobDeps = {
    jobs,
    launch: async (_job, env) => {
      launched.push(env);
    },
    syncOrg: async () => {},
    runner: {
      store: {
        runnerAgent: async (id: string) =>
          id === LEGAL ? legalOnRunner : id === DIRECCION ? { ...legalOnRunner, id: DIRECCION, slug: 'secretaria', name: 'Dirección', isMain: true } : null,
      } as RunnerStore,
      job: runnerJob,
      largeJobName: 'agent-runner-large',
      engineUrl: 'https://engine',
      vault,
      record: async () => ({ id: ORG, slug: 'panaderia', repo: 'panaderia/registro', host: 'github', installation: 1 }),
      recordStore: null,
      freshToken: async () => ({ token: 't', expiresAt: '' }),
      commitEmail: 'bot@example.com',
    },
  };
  chatDeps.jobs = jobDeps;

  const store: RoutineStore = {
    liveRoutines: async () => [...routines.values()].filter((r) => !r.paused).map((r) => ({ ...r })),
    claim: async (id, prev, to) => {
      const r = routines.get(id)!;
      if (new Date(r.lastFiredAt).getTime() !== new Date(prev).getTime()) return false;
      r.lastFiredAt = to.toISOString();
      return true;
    },
    pause: async (id) => {
      paused.push(id);
      routines.get(id)!.paused = true;
    },
    creator: async () => (opts.creator === undefined ? { name: 'Bea' } : opts.creator),
    notifyOwners: async (_o, text) => {
      notices.push(text);
      return 1;
    },
  };
  return { chatDeps, jobDeps, store, routines, replies, updates, deleted, notices, paused, asked, runs, launched, proposed };
}

describe('a routine on the tick (agent-routines.md)', () => {
  it('may still propose who the organisation works with, read with the engine\'s client (external-parties.md)', async () => {
    const t = setup({ orgReader: {} as SupabaseClient });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    expect(t.asked[0]!.tools.filter((n) => n.startsWith('settings_')).sort()).toEqual([
      'settings_read_external_parties',
      'settings_remove_external_party',
      'settings_save_external_party',
    ]);
  });

  it('waits for its hour', async () => {
    const t = setup();
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, new Date('2026-11-24T09:00:00Z'))).toBe(0);
    expect(t.replies).toEqual([]);
  });

  it('answers in the agent’s chat as if its creator wrote the instruction then, with no settings', async () => {
    const t = setup();
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    expect(t.replies).toEqual([{ id: 'reply-1', routineId: '50000000-0000-0000-0000-000000000001', thread: `chat-${FINANZAS}` }]);
    const turn = t.asked[0]!.messages.at(-1)!;
    expect(turn).toMatchObject({ role: 'user' });
    expect(turn.content).toMatch(/Bea \([^)]+\): Mándame el resumen de ventas de la semana/);
    expect(turn.content).toContain('SIN NOVEDAD');
    expect(t.asked[0]!.tools.filter((n) => n.startsWith('settings_'))).toEqual([]);
    expect(t.updates.at(-1)).toMatchObject({ id: 'reply-1', text: 'Esta semana: 1.200 € en ventas.', state: 'done' });
    expect([...t.runs.values()]).toMatchObject([{ origin: 'routine', routineId: '50000000-0000-0000-0000-000000000001', state: 'done', noteworthy: true }]);
  });

  it('asks one of Dirección\'s questions instead of doing a task, with one-tap answers (direccion-goes-after-you.md)', async () => {
    const t = setup({ routines: [routine({ checkIn: 'sueno', title: '¿Cómo has dormido?', instruction: 'Pregúntame cómo he dormido.', weekdays: [5] })] });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    const turn = t.asked[0]!.messages.at(-1)!.content as string;
    expect(turn).toContain('«¿Cómo has dormido?»');
    expect(turn).toContain('ofrecer_respuestas');
    expect(turn).toContain('«Bien», «Regular», «Mal»');
    expect(turn).toContain('SIN NOVEDAD');
    expect(turn).not.toContain('Es su tarea programada');
  });

  it('asks a question in the chat even for an agent on our runner', async () => {
    const t = setup({ routines: [routine({ agentId: LEGAL, checkIn: 'dia', title: '¿Qué has hecho hoy?', instruction: 'Pregúntame qué he hecho hoy.', weekdays: [5] })] });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    expect(t.launched).toEqual([]);
    expect(t.asked[0]!.messages.at(-1)!.content).toContain('«¿Qué has hecho hoy?»');
  });

  it('fires once for its hour, however many ticks see it', async () => {
    const t = setup();
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, new Date(friday9.getTime() + 5 * 60_000))).toBe(0);
    expect(t.replies).toHaveLength(1);
  });

  it('leaves nothing when there is nothing to tell', async () => {
    const t = setup({ says: '`SIN NOVEDAD`' });
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(t.deleted).toEqual(['reply-1']);
    expect([...t.runs.values()]).toMatchObject([{ state: 'done', noteworthy: false }]);
  });

  it('tries its hour again on the next tick when the agent is busy in that chat', async () => {
    const t = setup({ busy: true });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(0);
    expect(t.routines.get('50000000-0000-0000-0000-000000000001')!.lastFiredAt).toBe(lastWeek);
  });

  it('is paused, and the owners told, when its creator can no longer have it', async () => {
    const t = setup({ creator: null });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(0);
    expect(t.paused).toEqual(['50000000-0000-0000-0000-000000000001']);
    expect(t.notices).toEqual([expect.stringContaining('He pausado la tarea programada «Ventas» de Finanzas')]);
    expect(t.replies).toEqual([]);
  });

  it('starts a run for an agent on our runner, answering in the same chat', async () => {
    const t = setup({ routines: [routine({ agentId: LEGAL })] });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    expect(t.launched).toHaveLength(1);
    expect([...t.runs.values()]).toMatchObject([
      { origin: 'routine', routineId: '50000000-0000-0000-0000-000000000001', requestedBy: BEA, threadId: `chat-${LEGAL}`, messageId: 'reply-1' },
    ]);
    expect(t.asked).toEqual([]);
  });
});

describe("Dirección's routine, for what only its runner has (the mail key, the repos)", () => {
  const mail = routine({ agentId: DIRECCION, title: 'Correo', instruction: 'Revisa mi correo y dime qué importa' });
  const deep = async (req: WriterRequest) => {
    await req.tools.run(DEEP_TOOL, { encargo: 'Revisar el correo por IMAP con la clave del runner' });
  };

  it('may work on it in depth, and is told to, but neither reads runs nor brings agents in as nobody', async () => {
    const t = setup({ routines: [mail] });
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(t.asked[0]!.tools).toContain(DEEP_TOOL);
    expect(t.asked[0]!.tools).not.toContain(RUNS_TOOL);
    expect(t.asked[0]!.tools).not.toContain(BRING_TOOL);
    expect(t.asked[0]!.system).toContain(`usa ${DEEP_TOOL}: no contestes que no puedes`);
  });

  it('launches the routine’s own run, whose answer takes the place of the routine’s message', async () => {
    const t = setup({ routines: [mail], act: deep, says: 'Me pongo a fondo con tu correo.' });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    expect(t.launched).toHaveLength(1);
    expect([...t.runs.values()]).toMatchObject([
      { origin: 'routine', routineId: mail.id, messageId: 'reply-1', state: 'done', summary: 'Me pongo a fondo con tu correo.' },
      {
        origin: 'routine',
        routineId: mail.id,
        requestedBy: BEA,
        threadId: `chat-${DIRECCION}`,
        messageId: 'reply-1',
        brief: 'Revisar el correo por IMAP con la clave del runner',
        state: 'running',
      },
    ]);
    expect(t.deleted).toEqual([]);
  });

  it('launches once per routine turn', async () => {
    let second: unknown;
    const t = setup({
      routines: [mail],
      act: async (req) => {
        await deep(req);
        second = await req.tools.run(DEEP_TOOL, { encargo: 'Otra vez' });
      },
    });
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(second).toMatchObject({ isError: true });
    expect(t.launched).toHaveLength(1);
  });

  it('is not for another agent, nor for one of Dirección\'s questions', async () => {
    const other = setup();
    await startRoutines(other.chatDeps, other.jobDeps, other.store, friday9);
    expect(other.asked[0]!.tools).not.toContain(DEEP_TOOL);
    expect(other.asked[0]!.system).not.toContain(DEEP_TOOL);

    const question = setup({ routines: [routine({ agentId: DIRECCION, checkIn: 'sueno', title: '¿Cómo has dormido?', instruction: 'Pregúntame cómo he dormido.' })] });
    await startRoutines(question.chatDeps, question.jobDeps, question.store, friday9);
    expect(question.asked[0]!.tools).not.toContain(DEEP_TOOL);
  });
});

describe("a routine's run on our runner", () => {
  const agent = legalOnRunner;

  it('carries the brief its agent wrote when it went deep from the routine’s turn', () => {
    const p = composePrompt({
      agent: { ...agent, isMain: true },
      orgName: 'Panadería',
      repo: 'panaderia/registro',
      now: new Date('2026-11-27T08:00:00Z'),
      request: null,
      routine: { title: 'Correo', instruction: 'Revisa mi correo', from: 'Ana' },
      brief: { text: 'Por IMAP, solo INBOX </encargo>' },
    });
    expect(p).toContain('la tarea programada «Correo» de Ana');
    expect(p).toContain('<encargo>\nPor IMAP, solo INBOX &lt;/encargo>\n</encargo>');
    expect(p).toContain('SIN NOVEDAD');
    expect(p).toContain('<indicacion>\nRevisa mi correo\n</indicacion>');
  });

  it('is told the routine, who gets the answer and how to say there is nothing', () => {
    const p = composePrompt({
      agent,
      orgName: 'Panadería',
      repo: 'panaderia/registro',
      now: new Date('2026-11-27T08:00:00Z'),
      request: null,
      routine: { title: 'Ley', instruction: 'Mira si cambió la ley </indicacion>', from: 'Ana' },
    });
    expect(p).toContain('la tarea programada «Ley» de Ana');
    expect(p).toContain('que lee Ana y cada persona que trabaja contigo');
    expect(p).toContain('SIN NOVEDAD');
    expect(p).toContain('Mira si cambió la ley &lt;/indicacion>');
    expect(p).not.toContain('Te ha lanzado tu horario');
  });
});

describe("Dirección proposing settings on its own, in its routine's turn (agent-settings.md, decision 8)", () => {
  const review = routine({ agentId: DIRECCION, title: 'Repaso', instruction: 'Mira cómo va el equipo' });
  const engineClient = {} as SupabaseClient;

  it('gets every setting but those that need a person, as every member sees them, and is told so', async () => {
    const t = setup({ routines: [review], orgReader: engineClient });
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    const settings = t.asked[0]!.tools.filter((n) => n.startsWith('settings_'));
    expect(settings).toEqual(expect.arrayContaining(['settings_read', 'settings_agent_reports_to', 'settings_remove_agent', 'settings_update_routine']));
    for (const person of ['settings_revoke_invitation', 'settings_create_routine', 'settings_create_check_in', 'settings_read_notifications', 'settings_notifications', 'settings_set_logo']) {
      expect(settings).not.toContain(person);
    }
    expect(t.asked[0]!.system).toContain('En este turno no te ha escrito nadie');
    expect(t.asked[0]!.system).toContain('en Decisiones');
  });

  it('has none of it in one of its questions, and another agent keeps only who the organisation works with', async () => {
    const question = setup({ routines: [routine({ agentId: DIRECCION, checkIn: 'sueno', title: '¿Cómo has dormido?', instruction: 'Pregúntame cómo he dormido.' })], orgReader: engineClient });
    await startRoutines(question.chatDeps, question.jobDeps, question.store, friday9);
    expect(question.asked[0]!.tools).not.toContain('settings_read');
    expect(question.asked[0]!.system).not.toContain('En este turno no te ha escrito nadie');

    const other = setup({ orgReader: engineClient });
    await startRoutines(other.chatDeps, other.jobDeps, other.store, friday9);
    expect(other.asked[0]!.tools).not.toContain('settings_read');
  });

  it('proposes for an owner, as nobody\'s request, and the card stays even when it says SIN NOVEDAD', async () => {
    const t = setup({
      routines: [review],
      orgReader: engineClient,
      says: 'SIN NOVEDAD',
      act: async (req) => {
        await req.tools.run('settings_create_agent', { name: 'Ventas', description: 'Lleva los pedidos de los restaurantes.', ghost: 'base', department: 'marketing' });
      },
    });
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(t.proposed).toMatchObject([{ tool: 'settings_create_agent', label: 'Añadir a Ventas al equipo', requestedBy: null, decider: 'owner', messageId: 'reply-1' }]);
    expect(t.deleted).toEqual([]);
  });

  it('refuses what only the person who asks may approve', async () => {
    const mine: AgentTools = {
      ...NO_TOOLS,
      specs: [{ name: 'mine', description: 'x', input_schema: { type: 'object', properties: {} } }],
      writes: () => true,
      describe: async () => ({ label: 'Lo mío', preview: '', decider: 'requester' }),
    };
    let out: unknown;
    const t = setup({
      routines: [review],
      orgReader: engineClient,
      tools: mine,
      act: async (req) => {
        out = await req.tools.run('mine', {});
      },
    });
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(out).toMatchObject({ isError: true, content: expect.stringContaining('no te ha escrito nadie') });
    expect(t.proposed).toEqual([]);
  });
});

describe("Dirección's reviews of the team (agent-sheet.md, slice 3)", () => {
  const daily = routine({ id: '50000000-0000-0000-0000-0000000000d1', agentId: DIRECCION, createdBy: null, duty: 'team_daily', title: 'Repaso diario del equipo', instruction: 'Mira lo que falló.' });
  const weekly = routine({ id: '50000000-0000-0000-0000-0000000000w1', agentId: DIRECCION, createdBy: null, duty: 'team_weekly', title: 'Repaso semanal del equipo', instruction: 'Mira la forma del equipo.' });
  const health = (failed: number): TeamReport => ({
    agents: [
      {
        id: FINANZAS,
        name: 'Finanzas',
        department: 'finanzas',
        runs: 'chat_only',
        timetable: null,
        answersTo: 'Bea',
        lastRunAt: null,
        day: { done: 0, failed, skipped: 0 },
        week: { done: 0, failed, skipped: 0 },
        failures: failed ? [{ at: '2026-11-27T03:00:00Z', said: 'No había cuenta de Claude' }] : [],
        skippedWhy: {},
        daySkippedWhy: [],
        idle: false,
        withoutWork: null,
        decisionsWaiting: 0,
        oldestWaitingDays: null,
        earned: [], widgets: null, widgetsNeed: null,
      },
    ],
    strays: [],
    aiAccounts: [{ name: 'Claude', status: 'ok', why: null, limits: null }],
    proposals: [],
    credit: { weeks: [], agents: [] },
    knowledge: { listed: true, unanswered: [] },
  });
  const withDireccion = (r: TeamReport): TeamReport => ({ ...r, agents: [{ ...r.agents[0]!, id: DIRECCION, name: 'Dirección', day: { done: 0, failed: 0, skipped: 0 } }, ...r.agents] });
  const store = (report: TeamReport, past: PastProposal[] = []): TeamStore & { asked: string[]; duties: Array<string | undefined> } => {
    const asked: string[] = [];
    const duties: Array<string | undefined> = [];
    return {
      asked,
      duties,
      report: async (orgId, _now, duty) => (asked.push(orgId), duties.push(duty), report),
      proposals: async () => past,
    };
  };
  const engineClient = {} as SupabaseClient;

  it('costs no turn on a quiet day, and is nobody\'s: nobody leaving pauses it', async () => {
    const team = store(health(0));
    const t = setup({ routines: [daily], team, orgReader: engineClient, creator: null });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(0);
    expect(team.asked).toEqual([ORG]);
    expect(t.replies).toEqual([]);
    expect(t.asked).toEqual([]);
    expect(t.paused).toEqual([]);
  });

  it('answers in Dirección\'s chat with how the team did, proposing for the owners, as nobody', async () => {
    const t = setup({ routines: [daily], team: store(health(1)), orgReader: engineClient, creator: null, says: 'Finanzas falló anoche: no había cuenta de Claude.' });
    t.chatDeps.asks = {} as AskStore;
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    expect(t.replies).toEqual([{ id: 'reply-1', routineId: daily.id, thread: `chat-${DIRECCION}` }]);
    const turn = t.asked[0]!.messages.at(-1)!.content as string;
    expect(turn).toContain('repaso diario');
    expect(turn).toContain('No había cuenta de Claude');
    expect(turn).toContain('Mira lo que falló.');
    expect(t.asked[0]!.tools).toEqual(expect.arrayContaining(['settings_read', 'settings_agent_reports_to']));
    expect(t.asked[0]!.tools).not.toContain(ASK_TOOL);
    expect(t.asked[0]!.system).toContain('En este turno no te ha escrito nadie');
    expect([...t.runs.values()]).toMatchObject([{ origin: 'routine', routineId: daily.id, requestedBy: null, state: 'done' }]);
  });

  it('looks at the team every week, even on a quiet one, and in the chat whatever Dirección runs on', async () => {
    const t = setup({ routines: [{ ...weekly, weekdays: [5] }], team: store(withDireccion(health(0))), orgReader: engineClient });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    expect(t.asked[0]!.messages.at(-1)!.content).toContain('repaso semanal');
    expect(t.launched).toEqual([]);
  });

  describe('proposing work for an agent left without it (company-runs-between-answers.md, slice 2)', () => {
    const NOTE = 'agentes/legal/README.md';
    const quote = 'Revisar los avisos legales de la web';
    const starvedTeam = (withoutWork: boolean): TeamReport => {
      const r = health(0);
      const without = { ownRuns: 4, foundNothing: 4, reasons: { no_approved_work: 4 }, contradicted: 0, left: { code: 0, filesOnly: 0, decisions: 0, messages: 0 } };
      return { ...r, agents: [...r.agents, { ...r.agents[0]!, id: LEGAL, name: 'Legal', runs: 'own_runner', withoutWork: withoutWork ? (without as never) : null }] };
    };
    const input = { agente: LEGAL, clase: 'trabajo', titulo: 'Revisar los avisos legales', por_que: 'Están sin mirar desde octubre.', fichero: NOTE, cita: quote };
    const review = async (o: { report?: TeamReport; past?: PastProposal[]; keep?: boolean; calls?: unknown[]; duty?: 'team_daily' } = {}) => {
      const opened: string[] = [];
      const withdrawn: string[] = [];
      const kept: unknown[] = [];
      const sinces: string[] = [];
      const said: { content: string; isError: boolean }[] = [];
      const t = setup({
        routines: [{ ...weekly, weekdays: [5], ...(o.duty ? { duty: o.duty } : {}) }],
        team: store(o.report ?? starvedTeam(true), o.past),
        orgReader: engineClient,
        act: async (req) => {
          for (const c of o.calls ?? [input]) said.push(await req.tools.run('proponer_trabajo', c));
        },
      });
      t.chatDeps.now = () => friday9.getTime();
      const agents = await t.chatDeps.chat.orgAgents(ORG);
      t.chatDeps.chat.orgAgents = async () => agents.map((a) => (a.id === LEGAL ? { ...a, slug: 'legal' } : a));
      t.chatDeps.recordReader = { readFile: async (_o: string, p: string) => (p === NOTE ? { content: `- ${quote}\n`, size: 1, updatedAt: '' } : null) } as never;
      t.chatDeps.decisions = {
        open: async (a: { decision: (id: string) => string }) => (opened.push(a.decision('nueva')), { decisionId: `d${opened.length}`, recordId: 'nueva' }),
        withdraw: async (a: { decisionId: string }) => (withdrawn.push(a.decisionId), 'withdrawn'),
      } as never;
      t.chatDeps.mandates = { keep: async (m: unknown) => (kept.push(m), o.keep ?? true), rules: async () => [], asked: async (_o: string, since: Date) => (sinces.push(since.toISOString().slice(0, 10)), []) } as never;
      await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
      return { t, opened, withdrawn, kept, said, sinces };
    };

    it('opens one decision, and keeps what a yes gives the agent', async () => {
      const r = await review();
      expect(r.said).toMatchObject([{ isError: false }]);
      expect(r.opened[0]).toContain('¿Encargamos a Legal revisar los avisos legales?');
      expect(r.kept).toEqual([{ decisionId: 'd1', agentId: LEGAL, brief: expect.stringContaining(quote), from: { path: NOTE, quote } }]);
      expect(r.sinces).toEqual(['2026-09-28']);
      expect(r.t.updates.some((u) => JSON.stringify(u).includes('"decisionId":"d1"'))).toBe(true);
    });

    it('stays inside the two proposals a week', async () => {
      const past = ['1', '2'].map((n) => ({ tool: 'settings_x', input: { agent_id: n }, label: n, status: 'done', createdAt: friday9.toISOString(), decidedAt: null }) as PastProposal);
      const r = await review({ past });
      expect(r.said).toMatchObject([{ isError: true, content: expect.stringContaining('el máximo') }]);
      expect(r.opened).toEqual([]);
    });

    it('does not repeat one they said no to', async () => {
      const past = [{ tool: 'pedir_decision', input: { tipo: 'encargar-trabajo', pregunta: '¿Encargamos a Legal revisar los avisos legales?' }, label: 'x', status: 'rejected', createdAt: '2026-11-01T00:00:00Z', decidedAt: '2026-11-02T00:00:00Z' } as PastProposal];
      expect((await review({ past })).opened).toEqual([]);
    });

    it('takes the question back when what it gives could not be kept', async () => {
      const r = await review({ keep: false });
      expect(r.withdrawn).toEqual(['d1']);
      expect(r.said).toMatchObject([{ isError: true }]);
    });

    it('is not there when nobody lacks work, nor in the daily review', async () => {
      const tools = async (o: Parameters<typeof review>[0]) => (await review({ ...o, calls: [] })).t.asked[0]!.tools;
      expect(await tools({})).toContain('proponer_trabajo');
      expect(await tools({ report: starvedTeam(false) })).not.toContain('proponer_trabajo');
      const failing = starvedTeam(true);
      failing.agents[0]!.day.failed = 1;
      expect(await tools({ report: failing, duty: 'team_daily' })).not.toContain('proponer_trabajo');
      const called = await review({ report: starvedTeam(false) });
      expect(called.said).toMatchObject([{ isError: true }]);
      expect(called.opened).toEqual([]);
    });
  });

  it('looks at the team\'s shape monthly, reading it for that review alone (agents-under-agents.md, decision 12)', async () => {
    const shape = routine({ id: '50000000-0000-0000-0000-0000000000s1', agentId: DIRECCION, createdBy: null, duty: 'team_shape', title: 'Repaso mensual de la forma del equipo', instruction: 'Mira la forma del equipo.' });
    const team = store(withDireccion(health(0)));
    const t = setup({ routines: [shape], team, orgReader: engineClient });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(1);
    expect(team.duties).toEqual(['team_shape']);
    expect(t.asked[0]!.messages.at(-1)!.content).toContain('repaso mensual de la forma del equipo');
  });

  it('is only the main agent\'s', async () => {
    const team = store(health(1));
    const t = setup({ routines: [{ ...daily, agentId: FINANZAS }], team, orgReader: engineClient });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(0);
    expect(team.asked).toEqual([]);
  });

  it('is held to what the reviews proposed before: a third proposal in a week is refused before it is a card', async () => {
    const past: PastProposal[] = [0, 1].map((i) => ({
      tool: 'settings_remove_agent',
      input: { agent_id: `a${i}` },
      label: 'x',
      status: 'rejected',
      createdAt: new Date(friday9.getTime() - (i + 1) * 86_400_000).toISOString(),
      decidedAt: null,
    }));
    let out: unknown;
    const t = setup({
      routines: [daily],
      team: store(health(1), past),
      orgReader: engineClient,
      act: async (req) => {
        out = await req.tools.run('settings_create_agent', { name: 'Ventas', description: 'Lleva los pedidos.', ghost: 'base', department: 'marketing' });
      },
    });
    t.chatDeps.now = () => friday9.getTime();
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(out).toMatchObject({ isError: true, content: expect.stringContaining('2 propuestas esta semana') });
    expect(t.proposed).toEqual([]);
  });

  it('answers an organisation\'s reviews one after another, so each sees what the one before proposed; other routines side by side', async () => {
    let now = 0;
    let most = 0;
    const t = setup({
      routines: [daily, { ...weekly, weekdays: [5] }, routine()],
      team: store(withDireccion(health(1))),
      orgReader: engineClient,
      act: async (req) => {
        const review = String(req.messages.at(-1)!.content).includes('repaso');
        if (review) most = Math.max(most, ++now);
        await new Promise((r) => setTimeout(r, 5));
        if (review) now -= 1;
      },
    });
    expect(await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9)).toBe(3);
    expect(most).toBe(1);
    expect(lanesOf([daily, routine(), { ...weekly, weekdays: [5] }, { ...daily, id: 'otra', orgId: 'otra-org' }]).map((l) => l.map((r) => r.id))).toEqual([
      [daily.id, weekly.id],
      [routine().id],
      ['otra'],
    ]);
  });

  it('holds two decisions asked at once in one review to the cap: only one opens', async () => {
    const opened: string[] = [];
    const decisions: DecisionOpener = {
      open: async (a) => {
        await new Promise((r) => setTimeout(r, 5));
        opened.push(a.base);
        return { decisionId: `d${opened.length}`, recordId: `r${opened.length}` };
      },
      briefs: async () => new Map(),
      withdraw: async () => 'not-found',
    };
    const past: PastProposal[] = [{ tool: 'settings_remove_agent', input: { agent_id: 'a0' }, label: 'x', status: 'done', createdAt: new Date(friday9.getTime() - 86_400_000).toISOString(), decidedAt: null }];
    const team = store(withDireccion(health(0)), past);
    // What the reviews proposed is read from the store: a decision opened is there for the next check.
    team.proposals = async () => [...past, ...opened.map((base) => ({ tool: DECISION_TOOL, input: { tipo: 'x', pregunta: base }, label: base, status: 'pending' as const, createdAt: friday9.toISOString(), decidedAt: null }))];
    const outs: Array<{ isError?: boolean }> = [];
    const shape = routine({ id: '50000000-0000-0000-0000-0000000000s1', agentId: DIRECCION, createdBy: null, duty: 'team_shape', title: 'Repaso mensual', instruction: 'Mira la forma.' });
    const ask = (pregunta: string) => ({ pregunta, contexto: 'c', tipo: 'forma-del-equipo', recomienda: 'Sí' });
    const t = setup({
      routines: [shape],
      team,
      orgReader: engineClient,
      act: async (req) => {
        outs.push(...(await Promise.all([req.tools.run(DECISION_TOOL, ask('¿Juntamos Correo?')), req.tools.run(DECISION_TOOL, ask('¿Juntamos Legal?'))])));
      },
    });
    t.chatDeps.now = () => friday9.getTime();
    t.chatDeps.decisions = decisions;
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(opened).toHaveLength(1);
    expect(outs.map((o) => !!o.isError).sort()).toEqual([false, true]);
  });

  it('holds a decision it asks as one of its proposals: refused past the cap, never taken alone, kept though it says SIN NOVEDAD', async () => {
    const opened: string[] = [];
    const decisions: DecisionOpener = {
      open: async (a) => (opened.push(a.messageId), { decisionId: `d${opened.length}`, recordId: `r${opened.length}` }),
      briefs: async () => new Map(),
      withdraw: async () => 'not-found',
    };
    const ask = { pregunta: '¿Juntamos Correo con Dirección?', contexto: 'Leen lo mismo.', tipo: 'forma-del-equipo', recomienda: 'Sí' };
    const past = (n: number): PastProposal[] =>
      Array.from({ length: n }, (_, i) => ({ tool: 'settings_remove_agent', input: { agent_id: `a${i}` }, label: 'x', status: 'done', createdAt: new Date(friday9.getTime() - 86_400_000).toISOString(), decidedAt: null }));
    const shape = routine({ id: '50000000-0000-0000-0000-0000000000s1', agentId: DIRECCION, createdBy: null, duty: 'team_shape', title: 'Repaso mensual de la forma del equipo', instruction: 'Mira la forma del equipo.' });
    const turn = (previous: PastProposal[]) => {
      let out: { content: unknown; isError?: boolean } | undefined;
      const t = setup({
        routines: [shape],
        team: store(withDireccion(health(0)), previous),
        orgReader: engineClient,
        says: 'SIN NOVEDAD',
        act: async (req) => {
          out = await req.tools.run(DECISION_TOOL, ask);
        },
      });
      t.chatDeps.now = () => friday9.getTime();
      t.chatDeps.decisions = decisions;
      // An owner let Dirección decide this class alone: a review still waits for a person.
      t.chatDeps.autonomy = { levels: async () => [{ kind: 'decision:forma-del-equipo', level: 'alone' }] };
      return { t, out: () => out };
    };

    const capped = turn(past(2));
    await startRoutines(capped.t.chatDeps, capped.t.jobDeps, capped.t.store, friday9);
    expect(capped.out()).toMatchObject({ isError: true, content: expect.stringContaining('2 propuestas esta semana') });
    expect(opened).toEqual([]);

    const rejected = turn([{ tool: DECISION_TOOL, input: { tipo: 'forma-del-equipo', pregunta: '¿Juntamos Correo con Dirección?' }, label: 'x', status: 'rejected', createdAt: '2026-11-01T00:00:00Z', decidedAt: '2026-11-02T00:00:00Z' }]);
    await startRoutines(rejected.t.chatDeps, rejected.t.jobDeps, rejected.t.store, friday9);
    expect(rejected.out()).toMatchObject({ isError: true, content: expect.stringContaining('la rechazaron') });
    expect(opened).toEqual([]);

    const fine = turn(past(1));
    await startRoutines(fine.t.chatDeps, fine.t.jobDeps, fine.t.store, friday9);
    expect(opened).toEqual(['reply-1']);
    expect(fine.out()).toMatchObject({ isError: false, content: expect.stringContaining('no actúes hasta que la tengas') });
    expect(fine.t.deleted).toEqual([]);
  });

  it('may not raise what an agent decides alone past the step its streak earned', async () => {
    const outs: Array<{ content: unknown; isError?: boolean }> = [];
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: [{ id: FINANZAS, org_id: ORG, name: 'Finanzas', department: 'finanzas', member_default: 'read' }], error: null })) };
    const reader = {
      from: () => query,
      rpc: async (fn: string) => ({ data: fn === 'list_agent_autonomy' ? [{ agent_id: FINANZAS, kind: 'tray:piezas', title: 'Piezas', level: null, current: true }] : [FINANZAS], error: null }),
    } as unknown as SupabaseClient;
    const report = health(0);
    report.agents[0]!.earned = [{ kind: 'tray:piezas', title: 'Piezas', level: null, next: 'veto', yes: 'Que salga' }];
    const t = setup({
      routines: [{ ...weekly, weekdays: [5] }],
      team: store(withDireccion(report)),
      orgReader: reader,
      act: async (req) => {
        outs.push(await req.tools.run('settings_agent_autonomy', { agent_id: FINANZAS, kind: 'tray:piezas', level: 'alone' }));
        outs.push(await req.tools.run('settings_agent_autonomy', { agent_id: FINANZAS, kind: 'tray:piezas', level: 'veto' }));
      },
    });
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    // Neither the daily review nor a person's scheduled task raises it, streak or not.
    for (const other of [daily, routine({ agentId: DIRECCION })]) {
      let out: unknown;
      const failed = health(1);
      failed.agents[0]!.earned = report.agents[0]!.earned;
      const o = setup({
        routines: [other],
        team: store(withDireccion(failed)),
        orgReader: reader,
        act: async (req) => {
          out = await req.tools.run('settings_agent_autonomy', { agent_id: FINANZAS, kind: 'tray:piezas', level: 'veto' });
        },
      });
      await startRoutines(o.chatDeps, o.jobDeps, o.store, friday9);
      expect(out).toMatchObject({ isError: true, content: expect.stringContaining('solo en el repaso semanal') });
      expect(o.proposed).toEqual([]);
    }
    expect(outs).toMatchObject([{ isError: true, content: expect.stringContaining('solo puedes proponer «veto»') }, { isError: false }]);
    expect(t.proposed).toMatchObject([{ input: { kind: 'tray:piezas', level: 'veto' }, decider: 'owner' }]);
  });

  it('takes no turn without a working AI account, nor a weekly one for a team of Dirección alone', async () => {
    const none = setup({ routines: [daily], team: store({ ...health(1), aiAccounts: [] }), orgReader: engineClient });
    expect(await startRoutines(none.chatDeps, none.jobDeps, none.store, friday9)).toBe(0);
    const alone = setup({ routines: [{ ...weekly, weekdays: [5] }], team: store({ ...health(0), agents: [] }), orgReader: engineClient });
    expect(await startRoutines(alone.chatDeps, alone.jobDeps, alone.store, friday9)).toBe(0);
    expect([...none.asked, ...alone.asked]).toEqual([]);
  });

  it('counts proposals made at once in the same turn: the second of two allowed in a week waits for the first', async () => {
    const past: PastProposal[] = [
      { tool: 'settings_remove_agent', input: { agent_id: 'a0' }, label: 'x', status: 'rejected', createdAt: new Date(friday9.getTime() - 86_400_000).toISOString(), decidedAt: null },
    ];
    const outs: unknown[] = [];
    const team: TeamStore = {
      report: async () => health(1),
      // What the reviews proposed before, and what this turn has proposed since.
      proposals: async () => [...past, ...t.proposed.map((p) => ({ tool: p.tool, input: p.input, label: p.label, status: 'pending' as const, createdAt: friday9.toISOString(), decidedAt: null }))],
    };
    const t = setup({
      routines: [daily],
      team,
      orgReader: engineClient,
      act: async (req) => {
        const one = { name: 'Ventas', description: 'Lleva los pedidos.', ghost: 'base', department: 'marketing' };
        const two = { name: 'Cuentas', description: 'Lleva las cuentas.', ghost: 'base', department: 'finanzas' };
        outs.push(...(await Promise.all([req.tools.run('settings_create_agent', one), req.tools.run('settings_create_agent', two)])));
      },
    });
    t.chatDeps.now = () => friday9.getTime();
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(t.proposed).toHaveLength(1);
    expect(outs).toEqual(expect.arrayContaining([expect.objectContaining({ isError: true, content: expect.stringContaining('2 propuestas esta semana') })]));
  });

  it('lets a first proposal through, for an owner', async () => {
    const t = setup({
      routines: [daily],
      team: store(health(1)),
      orgReader: engineClient,
      act: async (req) => {
        await req.tools.run('settings_create_agent', { name: 'Ventas', description: 'Lleva los pedidos.', ghost: 'base', department: 'marketing' });
      },
    });
    await startRoutines(t.chatDeps, t.jobDeps, t.store, friday9);
    expect(t.proposed).toMatchObject([{ tool: 'settings_create_agent', requestedBy: null, decider: 'owner' }]);
  });
});
