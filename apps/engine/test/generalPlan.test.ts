import type { ChatMessage, Plan } from '@ghostaff/shared';
import { readPlanTask, type SyncAgent } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import type { AiAccount, AiUse, ChatAgent, Writer } from '../src/chat';
import { AGREED_SYSTEM, agreedPrompt, type GeneralPlanDeps, type GeneralPlanStore, MAX_PER_DAY, proposeFromGeneral, readAgreed, readableMessages } from '../src/generalPlan';
import { type PlanMember, projectPlan } from '../src/plan';
import { fakeRepo } from './fakeMemory';
import { fakePlanStore } from './fixtures/fakePlan';

// What people agreed in General, as Dirección's proposals (roadmap.md, PR 3, «From General»). The model is never
// called: its answers are fixtures, checked by readAgreed, and written through the plan's fakes.

const ORG = '10000000-0000-0000-0000-000000000001';
const GENERAL = '30000000-0000-0000-0000-0000000000ff';
const DAY = '2026-12-17';
const AGENTS: SyncAgent[] = [
  { id: 'a-dir', slug: 'direccion', name: 'Dirección', ghost: 'base' },
  { id: 'a-mkt', slug: 'marketing', name: 'Marketing', ghost: 'base' },
];
const CHAT_AGENTS: ChatAgent[] = [
  { id: 'a-dir', orgId: ORG, name: 'Dirección', slug: 'direccion', ghost: 'base', department: 'direccion', isMain: true },
  { id: 'a-mkt', orgId: ORG, name: 'Marketing', slug: 'marketing', ghost: 'redes', department: 'marketing' },
];
const MEMBERS: PlanMember[] = [{ userId: 'u-alv', name: 'Álvaro' }];

let n = 0;
function msg(text: string, p: Partial<ChatMessage> = {}): ChatMessage {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    threadId: GENERAL,
    authorKind: 'person',
    authorUserId: 'u-alv',
    authorAgentId: null,
    authorName: 'Álvaro',
    parts: [{ type: 'text', text }],
    state: 'done',
    steps: [],
    createdAt: `${DAY}T10:0${n % 10}:00Z`,
    ...p,
  };
}
/** A voice note, transcribed: the transcript is the text part after it. */
const voice = (transcript: string, by = 'Jaime') =>
  msg('', {
    authorName: by,
    parts: [
      { type: 'voice', path: `${ORG}/${GENERAL}/v.m4a`, mediaType: 'audio/mp4', durationMs: 30_000, transcription: 'done' },
      { type: 'text', text: transcript },
    ],
  });

const EMPTY: Plan = { milestones: [], tasks: [] };
const openTask = (id: string, title: string): Plan['tasks'][number] => ({
  id,
  title,
  state: 'todo',
  owner: null,
  milestone: null,
  due: null,
  notes: null,
  proposal: false,
  proposedBy: null,
  doubt: null,
  origin: null,
  created: null,
  done: null,
  agentToldAt: null,
  source: null,
  phase: null,
  updatedAt: '',
});

describe('readAgreed', () => {
  const messages = [msg('Mañana subo la ficha de Google Play'), voice('Igual deberíamos llamar a la gestoría, no sé'), msg('Que Marketing prepare el post del lanzamiento para el viernes 19')];
  const ctx = { day: DAY, messages, plan: EMPTY, agents: CHAT_AGENTS };

  it('turns the answer into proposals, each from the message it names, by who said it', () => {
    const answer =
      'Aquí va:\n```json\n' +
      JSON.stringify({
        hitos: [{ titulo: 'Android en la tienda', mes: '2026-12', para: '2026-12-24', mensaje: 1, duda: null }],
        tareas: [
          { titulo: 'Subir la ficha de Google Play', quien: 'Álvaro', hito: 'Android en la tienda', fecha: '2026-12-18', mensaje: 1, duda: null },
          { titulo: 'Llamar a la gestoría', quien: null, hito: null, fecha: null, mensaje: 2, duda: 'Lo dijo con un «igual» y un «no sé».' },
          { titulo: 'Preparar el post del lanzamiento', quien: 'marketing', hito: null, fecha: '2026-12-19', mensaje: 3, duda: null },
        ],
      }) +
      '\n```';
    expect(readAgreed(answer, ctx)).toEqual({
      milestones: [{ title: 'Android en la tienda', month: '2026-12', due: '2026-12-24', doubt: null, origin: { kind: 'message', messageId: messages[0]!.id, by: 'Álvaro', date: DAY } }],
      tasks: [
        { title: 'Subir la ficha de Google Play', owner: { kind: 'person', name: 'Álvaro' }, milestone: 'Android en la tienda', due: '2026-12-18', doubt: null, origin: { kind: 'message', messageId: messages[0]!.id, by: 'Álvaro', date: DAY } },
        { title: 'Llamar a la gestoría', owner: null, milestone: null, due: null, doubt: 'Lo dijo con un «igual» y un «no sé».', origin: { kind: 'audio', messageId: messages[1]!.id, by: 'Jaime', date: DAY } },
        // A name that is an agent's gives it to that agent.
        { title: 'Preparar el post del lanzamiento', owner: { kind: 'agent', slug: 'marketing' }, milestone: null, due: '2026-12-19', doubt: null, origin: expect.objectContaining({ messageId: messages[2]!.id }) },
      ],
    });
  });

  it('is nothing when nothing was agreed, and unreadable when it is no answer', () => {
    expect(readAgreed('{"hitos": [], "tareas": []}', ctx)).toEqual({ milestones: [], tasks: [] });
    expect(readAgreed('{}', ctx)).toEqual({ milestones: [], tasks: [] });
    expect(readAgreed('No se acordó nada.', ctx)).toBe('unreadable');
    expect(readAgreed('{"tareas": [', ctx)).toBe('unreadable');
  });

  it('drops what it can’t trace to a message or can’t write, and keeps the rest of one with a bad field', () => {
    const answer = JSON.stringify({
      hitos: [
        { titulo: 'Sin mes', mensaje: 1 },
        { titulo: 'Mes raro', mes: '2026-13', mensaje: 1 },
      ],
      tareas: [
        { titulo: 'Sin mensaje' },
        { titulo: 'Mensaje que no existe', mensaje: 9 },
        { titulo: 'Mensaje como texto', mensaje: '1' },
        { titulo: '', mensaje: 1 },
        { titulo: 'x'.repeat(201), mensaje: 1 },
        { titulo: 'Fecha y hito malos', fecha: '19/12', hito: 'un hito que no hay', quien: 42, mensaje: 1 },
      ],
    });
    expect(readAgreed(answer, ctx)).toEqual({
      milestones: [],
      tasks: [{ title: 'Fecha y hito malos', owner: null, milestone: null, due: null, doubt: null, origin: expect.objectContaining({ messageId: messages[0]!.id }) }],
    });
  });

  it('names a milestone the plan has by its id or its title, and one proposed in the answer by its title', () => {
    const plan: Plan = {
      milestones: [{ id: 'android', title: 'Android en la tienda', month: '2026-12', due: null, explanation: null, closed: false, note: null, proposal: false, proposedBy: null, doubt: null, origin: null, updatedAt: '' }],
      tasks: [],
    };
    const answer = JSON.stringify({
      hitos: [{ titulo: 'Base legal', mes: '2027-01', mensaje: 1 }],
      tareas: [
        { titulo: 'Hacer capturas', hito: 'Android en la tienda', mensaje: 1 },
        { titulo: 'Probar la build', hito: 'android', mensaje: 1 },
        { titulo: 'Asesoría legal: contratarla y firmar los términos', hito: 'base legal', mensaje: 1 },
      ],
    });
    const got = readAgreed(answer, { ...ctx, plan });
    if (got === 'unreadable') throw new Error('unreadable');
    expect(got.tasks.map((t) => [t.title, t.milestone])).toEqual([
      ['Hacer capturas', 'android'],
      ['Probar la build', 'android'],
      ['Asesoría legal: contratarla y firmar los términos', 'Base legal'],
    ]);
  });

  it('gives a name a member and an agent share to the member, and no task to a closed milestone', () => {
    const closed: Plan = {
      milestones: [{ id: 'viejo', title: 'Viejo', month: '2026-11', due: null, explanation: null, closed: true, note: null, proposal: false, proposedBy: null, doubt: null, origin: null, updatedAt: '' }],
      tasks: [],
    };
    const answer = JSON.stringify({ tareas: [{ titulo: 'Preparar el post', quien: 'Marketing', hito: 'viejo', mensaje: 1 }] });
    const got = readAgreed(answer, { ...ctx, plan: closed, members: ['Marketing'] });
    if (got === 'unreadable') throw new Error('unreadable');
    expect(got.tasks[0]).toMatchObject({ owner: { kind: 'person', name: 'Marketing' }, milestone: null });
  });

  it(`keeps at most ${MAX_PER_DAY} a day, milestones first`, () => {
    const answer = JSON.stringify({
      hitos: Array.from({ length: 3 }, (_, i) => ({ titulo: `Hito ${i}`, mes: '2027-01', mensaje: 1 })),
      tareas: Array.from({ length: 12 }, (_, i) => ({ titulo: `Tarea ${i}`, mensaje: 2 })),
    });
    const got = readAgreed(answer, ctx);
    if (got === 'unreadable') throw new Error('unreadable');
    expect(got.milestones).toHaveLength(3);
    expect(got.tasks).toHaveLength(MAX_PER_DAY - 3);
  });

  it('asks to look at the plan, merge one piece of work, group under a milestone, and give an owner only when named', () => {
    expect(AGREED_SYSTEM).toContain('lo que ya espera en «Revisar». No propongas lo que ya está, ni lo que cubre una tarea que ya hay.');
    expect(AGREED_SYSTEM).toContain('«Asesoría legal: contratarla y firmar los términos»');
    expect(AGREED_SYSTEM).toContain('tres o más cosas');
    expect(AGREED_SYSTEM).toContain('«que lo haga Marketing»');
    expect(AGREED_SYSTEM).toContain('Nunca porque la tarea parezca del trabajo de alguien');
  });

  it('shows the reader the whole open plan: milestones with their tasks, and what waits in «Revisar»', () => {
    const legal: Plan = {
      milestones: [{ id: 'base-legal', title: 'Base legal', month: '2027-01', due: null, explanation: null, closed: false, note: null, proposal: true, proposedBy: 'Dirección', doubt: null, origin: null, updatedAt: '' }],
      tasks: [
        { ...openTask('asesoria', 'Asesoría legal: contratarla y firmar los términos'), milestone: 'base-legal', proposal: true },
        { ...openTask('ficha', 'Subir la ficha de Google Play'), state: 'doing', owner: { kind: 'person', userId: 'u-alv', name: 'Álvaro' } },
        { ...openTask('vieja', 'Ya hecha'), state: 'done' },
      ],
    };
    const prompt = agreedPrompt(DAY, messages, legal);
    expect(prompt).toContain(
      [
        'Hitos abiertos, con sus tareas abiertas:',
        '- «Base legal» [base-legal], enero 2027: propuesto, espera en «Revisar».',
        '  - «Asesoría legal: contratarla y firmar los términos»: propuesta, espera en «Revisar».',
        'Otras tareas abiertas:',
        '- «Subir la ficha de Google Play»: en marcha, de Álvaro.',
      ].join('\n'),
    );
    expect(prompt).not.toContain('Ya hecha');
    expect(agreedPrompt(DAY, messages, EMPTY)).toContain('El plan no tiene hitos ni tareas abiertas.');
  });

  it('numbers only what was said: not a reply still being written, nor an empty message', () => {
    const working = msg('', { authorKind: 'agent', authorName: 'Dirección', state: 'working' });
    expect(readableMessages([messages[0]!, working, msg('   '), messages[1]!])).toEqual([messages[0], messages[1]]);
  });
});

describe('proposeFromGeneral', () => {
  function setup(opts: { answer?: string; accounts?: AiAccount[]; days?: Array<{ orgId: string; day: string }>; agents?: ChatAgent[]; record?: boolean; messages?: ChatMessage[] } = {}) {
    const r = fakeRepo();
    const db = fakePlanStore(AGENTS, MEMBERS);
    const read = new Set<string>();
    const released: string[] = [];
    const days = opts.days ?? [{ orgId: ORG, day: DAY }];
    const store: GeneralPlanStore = {
      due: async (_since, limit) => days.filter((d) => !read.has(`${d.orgId}/${d.day}`)).slice(0, limit),
      claim: async (orgId, day) => {
        const key = `${orgId}/${day}`;
        if (read.has(key)) return false;
        read.add(key);
        return true;
      },
      release: async (orgId, day) => {
        read.delete(`${orgId}/${day}`);
        released.push(day);
      },
    };
    const prompts: Array<{ system: string; prompt: string }> = [];
    const used: AiUse[] = [];
    const write: Writer = async (req) => {
      prompts.push({ system: req.system, prompt: String(req.messages[0]!.content) });
      req.onText(opts.answer ?? '{"hitos": [], "tareas": []}');
    };
    const deps: GeneralPlanDeps = {
      chat: {
        aiAccounts: async () => opts.accounts ?? [{ id: 'key-1', provider: 'anthropic' }],
        recordAiUse: async (u) => {
          used.push(u);
        },
        orgAgents: async () => opts.agents ?? CHAT_AGENTS,
      },
      writerFor: async () => write,
      general: {
        chatOf: async () => GENERAL,
        messagesBetween: async () => opts.messages ?? [msg('Mañana subo la ficha de Google Play')],
      },
      store,
      plan: { store: db.store, read: db.read, now: () => new Date('2026-12-18T09:00:00Z') },
      repoFor: async () => (opts.record === false ? null : r.repo),
      now: () => new Date('2026-12-18T09:00:00Z'),
    };
    return { deps, ...r, ...db, read, released, prompts, used };
  }
  const AGREED = JSON.stringify({ tareas: [{ titulo: 'Subir la ficha de Google Play', quien: 'Álvaro', mensaje: 1 }] });

  it('writes what was agreed as Dirección’s proposals, once a day', async () => {
    const s = setup({ answer: AGREED });
    expect(await proposeFromGeneral(s.deps)).toBe(1);
    expect(s.prompts[0]!.prompt).toContain('#1 Álvaro');
    expect(s.prompts[0]!.prompt).toContain('Mañana subo la ficha de Google Play');
    expect(readPlanTask(s.state.files['plan/tareas/subir-la-ficha-de-google-play.yaml']!)).toMatchObject({
      proposal: true,
      proposedBy: 'Dirección',
      owner: { kind: 'person', name: 'Álvaro' },
      origin: { kind: 'message', by: 'Álvaro', date: DAY },
    });
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Dirección propone «Subir la ficha de Google Play»']);
    expect(s.used).toHaveLength(1);
    // The same day is never read again.
    expect(await proposeFromGeneral(s.deps)).toBe(0);
    expect(s.prompts).toHaveLength(1);
    expect(s.state.commits).toHaveLength(1);
  });

  it('writes nothing the plan has, nor the same twice: the engine checks, not only the prompt', async () => {
    const answer = JSON.stringify({
      tareas: [
        { titulo: 'Subir la ficha de google play', mensaje: 1 },
        { titulo: 'Hacer capturas', mensaje: 1 },
        { titulo: 'Hacer las capturas', mensaje: 1 },
      ],
    });
    const s = setup({ answer });
    // Proposed the day before, waiting in «Revisar».
    s.state.files['plan/tareas/ficha.yaml'] = 'titulo: Subir la ficha de Google Play\nestado: por-hacer\npropuesta: true\npropone: Dirección\n';
    await projectPlan(s.store, s.repo, ORG, (await s.repo.head()).sha);
    expect(await proposeFromGeneral(s.deps)).toBe(1);
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Dirección propone «Hacer capturas»']);
  });

  it('writes nothing when nothing was agreed, and doesn’t read that day again', async () => {
    const s = setup();
    expect(await proposeFromGeneral(s.deps)).toBe(0);
    expect(s.state.commits).toEqual([]);
    expect(s.read.has(`${ORG}/${DAY}`)).toBe(true);
  });

  it('gives the day back when no account could read it, and spends nothing', async () => {
    const s = setup({ accounts: [] });
    expect(await proposeFromGeneral(s.deps)).toBe(0);
    expect(s.released).toEqual([DAY]);
    expect(s.read.size).toBe(0);
  });

  it('reads an unreadable answer once: no second spend on the same day', async () => {
    const s = setup({ answer: 'Se acordó subir la ficha.' });
    expect(await proposeFromGeneral(s.deps)).toBe(0);
    expect(await proposeFromGeneral(s.deps)).toBe(0);
    expect(s.prompts).toHaveLength(1);
    expect(s.state.commits).toEqual([]);
  });

  it('marks read, without a call, the day of an organisation without a main agent with a folder or without a record', async () => {
    for (const opts of [{ agents: [CHAT_AGENTS[1]!] }, { agents: [{ ...CHAT_AGENTS[0]!, slug: null }] }, { record: false }]) {
      const s = setup({ answer: AGREED, ...opts });
      expect(await proposeFromGeneral(s.deps)).toBe(0);
      expect(s.prompts).toEqual([]);
      expect(s.state.commits).toEqual([]);
      expect(s.read.has(`${ORG}/${DAY}`)).toBe(true);
    }
  });

  it('leaves the day for the next tick when finding out fails before the call', async () => {
    const s = setup({ answer: AGREED });
    const reach = s.deps.repoFor;
    s.deps.repoFor = async () => Promise.reject(new Error('forgejo down'));
    const error = console.error;
    console.error = () => {};
    try {
      expect(await proposeFromGeneral(s.deps)).toBe(0);
    } finally {
      console.error = error;
    }
    expect(s.read.size).toBe(0);
    s.deps.repoFor = reach;
    expect(await proposeFromGeneral(s.deps)).toBe(1);
  });

  it('an empty answer was paid for: the day is not given back', async () => {
    const s = setup({ answer: '   ' });
    expect(await proposeFromGeneral(s.deps)).toBe(0);
    expect(s.released).toEqual([]);
    expect(await proposeFromGeneral(s.deps)).toBe(0);
    expect(s.prompts).toHaveLength(1);
  });

  it('days given back hold no other organisation’s day up', async () => {
    const others = ['2', '3', '4', '5'].map((d) => ({ orgId: `10000000-0000-0000-0000-00000000000${d}`, day: DAY }));
    const s = setup({ answer: AGREED, days: others });
    // The first three organisations have no account that can read; the fourth has.
    s.deps.chat.aiAccounts = async (orgId) => (orgId.endsWith('5') ? [{ id: 'key-1', provider: 'anthropic' }] : []);
    expect(await proposeFromGeneral(s.deps)).toBe(1);
    expect(s.released).toHaveLength(3);
  });

  it('a write the plan refuses is logged, and the next day still goes', async () => {
    const other = '10000000-0000-0000-0000-000000000002';
    const s = setup({ answer: AGREED, days: [{ orgId: ORG, day: '2026-12-16' }, { orgId: other, day: DAY }] });
    let first = true;
    const commit = s.repo.commit.bind(s.repo);
    s.repo.commit = async (...a) => {
      if (first) {
        first = false;
        throw new Error('forgejo down');
      }
      return commit(...a);
    };
    const errors: unknown[] = [];
    const error = console.error;
    console.error = (...a: unknown[]) => void errors.push(a);
    try {
      expect(await proposeFromGeneral(s.deps)).toBe(1);
    } finally {
      console.error = error;
    }
    expect(JSON.stringify(errors)).toContain('engine.general.plan.failed');
    expect(s.state.commits).toHaveLength(1);
  });
});
