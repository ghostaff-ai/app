import { readDecision, writeDecision } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import { briefOf, decisionFromInput, decisionToolSpec, decisionLine, type DecisionOpener, proposeDecision, withdrawDecision } from '../src/decisionAsks';
import { toTurns } from '../src/chat';
import { wakeLine } from '../src/decisionWakes';

const who = { propone: 'redes', area: 'Marketing', today: '2026-11-25' };
const waits = async () => null;

describe('pedir_decision', () => {
  it('says not to wait where an owner let it decide, and to wait at «asks», with nobody choosing, or for one of high importance', async () => {
    const opener: DecisionOpener = { open: async (a) => ({ decisionId: 'row-1', recordId: a.base }), briefs: async () => new Map(), withdraw: async () => 'withdrawn' };
    const at = { orgId: 'o', agentId: 'a', messageId: 'm1', ...who };
    const base = { pregunta: '¿Subo el pan?', contexto: 'c', tipo: 'precio', recomienda: 'Subirlo' };
    const said = async (level: 'asks' | 'veto' | 'alone' | null, more: object = {}) => {
      const asked: string[] = [];
      const r = await proposeDecision(opener, at, { ...base, ...more }, [], async (tipo) => (asked.push(tipo), level));
      return { text: r.outcome.content, asked };
    };
    const veto = await said('veto');
    expect(veto.asked).toEqual(['precio']);
    expect(veto.text).toContain('Aquí no esperas el OK: hazlo ya');
    expect(veto.text).toContain('Si luego te dan el OK, no lo repitas: ya está hecho.');
    expect(veto.text).not.toContain('no actúes hasta que la tengas');
    expect((await said('alone')).text).toContain('Aquí decides tú: hazlo ya');
    for (const level of ['asks', null] as const) expect((await said(level)).text).toContain('no actúes hasta que la tengas');
    const high = await said('alone', { importancia: 'alta' });
    expect(high.text).toContain('no actúes hasta que la tengas');
    expect(high.text).not.toContain('hazlo ya');
  });

  it('builds a file the reader takes, with options and the pick by id', () => {
    const d = decisionFromInput(
      {
        pregunta: '¿Cuándo publico el roscón?',
        contexto: 'El lunes tuvo el doble.',
        tipo: 'Cuándo publicar',
        recomienda: 'lunes',
        opciones: [
          { id: 'lunes', texto: 'El lunes', con: 'Más visitas.' },
          { id: 'viernes', texto: 'El viernes' },
        ],
        importancia: 'alta',
        fuentes: ['Instagram, 2025'],
      },
      who,
    );
    expect(d).toMatchObject({ area: 'marketing', tipo: 'cuando-publicar', propone: 'redes', creada: '2026-11-25', recomienda: 'lunes', importancia: 'alta' });
    expect(d.opciones).toHaveLength(2);
  });

  it('builds a «Pendiente de ti»: one button, «Hecho» by default, read back by the record', () => {
    const d = decisionFromInput({ pregunta: '¿Pruebas la beta en tu móvil?', contexto: 'Faltan tres pruebas a mano.', tipo: 'prueba-a-mano', pendiente: true }, who);
    expect(d).toMatchObject({ pendiente: true, recomienda: 'Hecho' });
    expect(readDecision('x', writeDecision({ id: 'x', ...d }))).toMatchObject({ pendiente: true, recomienda: 'Hecho' });
    expect(() => decisionFromInput({ pregunta: '¿X?', contexto: 'c', tipo: 't', pendiente: true, con_no: 'Nada.' }, who)).toThrow(/un solo botón.*con_no/);
    expect(() => decisionFromInput({ pregunta: '¿X?', contexto: 'c', tipo: 't', pendiente: true, importancia: 'alta' }, who)).toThrow(/importancia/);
    expect(() => decisionFromInput({ pregunta: '¿X?', contexto: 'c', tipo: 't' }, who)).toThrow(/recomienda/);
    expect(decisionToolSpec().input_schema.required).not.toContain('recomienda');
  });

  it('keeps what it asks for, and refuses a word that is none of them', () => {
    const ask = (more: object) => decisionFromInput({ pregunta: '¿Compro la harina?', contexto: 'c', tipo: 'compra', recomienda: 'Comprarla', ...more }, who);
    expect(ask({ pide: 'dinero' }).pide).toBe('dinero');
    expect(ask({})).not.toHaveProperty('pide');
    expect(() => ask({ pide: 'permiso' })).toThrow(/`pide` es rumbo, visto-bueno, dinero/);
  });

  it('tells the agent what came of what it asked a person to do', () => {
    const row = { id: 'd9', question: '¿Pruebas la beta?', recommendation: 'Hecho', options: [], recommended_option: null, answer_option: null, closed_at: null, to_do: true };
    const done = briefOf({ ...row, answer: 'ok', answered_by_name: 'Álvaro', answer_note: null });
    expect(done.choices).toEqual(['Hecho']);
    expect(decisionLine(done, 'mine', '')).toBe('[Pedí a una persona: «¿Pruebas la beta?»; hecho, según Álvaro.]');
    expect(wakeLine([done], false)).toContain('acaban de responder a lo que pediste. [Pedí a una persona');
    const words = briefOf({ ...row, answer: 'nota', answered_by_name: 'Álvaro', answer_note: 'Falla el login' });
    expect(decisionLine(words, 'mine', '')).toBe('[Pedí a una persona: «¿Pruebas la beta?»; contestado por Álvaro: «Falla el login».]');
    const waiting = briefOf({ ...row, answer: null, answered_by_name: null, answer_note: null });
    expect(decisionLine(waiting, 'mine', '')).toBe('[Pedí a una persona: «¿Pruebas la beta?»; id d9; todavía pendiente.]');
  });

  it('refuses what the reader would refuse, in words the model can fix from', () => {
    expect(() => decisionFromInput({ pregunta: '¿X?', contexto: 'c', tipo: 't', recomienda: 'martes', opciones: [{ id: 'a', texto: 'A' }, { id: 'b', texto: 'B' }] }, who)).toThrow(/recomienda/);
    expect(() => decisionFromInput({ contexto: 'c', tipo: 't', recomienda: 'Sí' }, who)).toThrow(/pregunta/);
  });

  it('keeps the first view short and free of code, and sends what is long under it', () => {
    const base = { pregunta: '¿Subo el pan?', contexto: 'c', tipo: 'precio', recomienda: 'Subirlo' };
    const largo = Array.from({ length: 60 }, () => 'palabra').join(' ');
    expect(() => decisionFromInput({ ...base, contexto: largo }, who)).toThrow(/`contexto` tiene 60 palabras y el máximo es 20.*`detalle`/);
    expect(() => decisionFromInput({ ...base, con_si: 'Ejecuto `gh run list`' }, who)).toThrow(/código/);
    expect(decisionFromInput({ ...base, detalle: largo }, who).detalle).toBe(largo);
  });

  it('carries what to watch, and refuses what the app cannot play', () => {
    const base = { pregunta: '¿Sale el vídeo?', contexto: 'c', tipo: 'video', recomienda: 'Sí' };
    expect(decisionFromInput({ ...base, medios: ['gs://mi-bucket/v.mp4', 'https://www.instagram.com/reel/DfqkDKXRWe5/?igsh=x'] }, who).medios).toEqual(['gs://mi-bucket/v.mp4', 'https://www.instagram.com/reel/DfqkDKXRWe5/']);
    expect(() => decisionFromInput({ ...base, medios: ['https://panel.example.com/v'] }, who)).toThrow(/gs:\/\//);
  });

  it('opens it in the record and puts a card in the message', async () => {
    const opened: string[] = [];
    const opener: DecisionOpener = {
      async open(a) {
        const yaml = a.decision(a.base);
        readDecision(a.base, yaml);
        opened.push(`${a.base}@${a.messageId}`);
        return { decisionId: 'row-1', recordId: a.base };
      },
      briefs: async () => new Map(),
      withdraw: async () => 'withdrawn',
    };
    const r = await proposeDecision(opener, { orgId: 'o', agentId: 'a', messageId: 'm1', ...who }, { pregunta: '¿Subo el pan?', contexto: 'c', tipo: 'precio', recomienda: 'Subirlo' }, [], waits);
    expect(r.part).toEqual({ type: 'decision', decisionId: 'row-1', question: '¿Subo el pan?' });
    expect(r.outcome.isError).toBe(false);
    expect(opened).toEqual(['redes-subo-el-pan@m1']);
  });

  it('writes the blocks it can draw into the file, and names the others back to the agent', async () => {
    const bars = { tipo: 'barras', titulo: 'El barrio', unidad: '€', barras: [{ etiqueta: 'Horno Real', valor: 4.6 }, { etiqueta: 'Tú', valor: 4.2, marcada: true }] };
    const bloques = [bars, { tipo: 'embudo', titulo: 'Ventas' }];
    const input = { pregunta: '¿Subo el pan?', contexto: 'c', tipo: 'precio', recomienda: 'Subirlo', bloques };
    expect(decisionFromInput(input, who).bloques).toEqual([bars]);
    let written = '';
    const opener: DecisionOpener = {
      async open(a) {
        written = a.decision(a.base);
        return { decisionId: 'row-1', recordId: a.base };
      },
      briefs: async () => new Map(),
      withdraw: async () => 'withdrawn',
    };
    const r = await proposeDecision(opener, { orgId: 'o', agentId: 'a', messageId: 'm1', ...who }, input, [], waits);
    expect(readDecision('x', written).bloques).toEqual([bars]);
    expect(r.outcome.isError).toBe(false);
    expect(r.outcome.content).toMatch(/el bloque 2 \(tipo «embudo» no existe/);
    const notList = { pregunta: '¿X?', contexto: 'c', tipo: 't', recomienda: 'Sí', bloques: 'mucho' };
    expect(decisionFromInput(notList, who)).not.toHaveProperty('bloques');
    expect((await proposeDecision(opener, { orgId: 'o', agentId: 'a', messageId: 'm2', ...who }, notList, [], waits)).outcome.content).toMatch(/`bloques` debe ser una lista/);
    const huge = { ...bars, nota: 'x'.repeat(5000) };
    expect(decisionFromInput({ ...input, bloques: [huge, bars] }, who).bloques).toEqual([bars]);
  });

  it('tells the agent when to draw', () => {
    const spec = decisionToolSpec();
    expect(spec.description).toMatch(/`barras`/);
    const bloques = (spec.input_schema.properties as Record<string, { description?: string }>).bloques;
    expect(bloques?.description).toMatch(/precios o importes comparados → `barras`/);
  });

  it('says so when the organisation has no record yet', async () => {
    const opener: DecisionOpener = { open: async () => null, briefs: async () => new Map(), withdraw: async () => 'withdrawn' };
    const r = await proposeDecision(opener, { orgId: 'o', agentId: 'a', messageId: 'm1', ...who }, { pregunta: '¿X?', contexto: 'c', tipo: 't', recomienda: 'Sí' }, [], waits);
    expect(r.outcome.isError).toBe(true);
    expect(r.part).toBeUndefined();
  });
});

describe('retirar_decision (card-screen.md, PR 3)', () => {
  const asked: unknown[] = [];
  const opener = (outcome: Awaited<ReturnType<DecisionOpener['withdraw']>>): DecisionOpener => ({
    open: async () => null,
    briefs: async () => new Map(),
    withdraw: async (a) => {
      asked.push(a);
      return outcome;
    },
  });

  it('withdraws the decision as this agent of this organisation, with the reason', async () => {
    asked.length = 0;
    const r = await withdrawDecision(opener('withdrawn'), { orgId: 'o', agentId: 'a' }, { decision: 'd1', motivo: 'Ana ya lo decidió en el chat' });
    expect(r.isError).toBe(false);
    expect(asked).toEqual([{ orgId: 'o', agentId: 'a', decisionId: 'd1', why: 'Ana ya lo decidió en el chat' }]);
  });

  it('says why one stays, in words the model can act on', async () => {
    expect(await withdrawDecision(opener('answered'), { orgId: 'o', agentId: 'a' }, { decision: 'd1', motivo: 'x' })).toMatchObject({ isError: true, content: expect.stringContaining('respondida') });
    expect(await withdrawDecision(opener('not-yours'), { orgId: 'o', agentId: 'a' }, { decision: 'd1', motivo: 'x' })).toMatchObject({ isError: true, content: expect.stringContaining('otro agente') });
    asked.length = 0;
    expect(await withdrawDecision(opener('withdrawn'), { orgId: 'o', agentId: 'a' }, { motivo: 'x' })).toMatchObject({ isError: true });
    expect(await withdrawDecision(opener('withdrawn'), { orgId: 'o', agentId: 'a' }, { decision: 'd1' })).toMatchObject({ isError: true });
    expect(asked).toEqual([]);
  });
});

describe('what the agent reads back', () => {
  const brief = briefOf({
    id: 'd1',
    question: '¿Cuándo publico?',
    recommendation: 'El lunes',
    options: [
      { id: 'viernes', text: 'El viernes' },
      { id: 'lunes', text: 'El lunes' },
    ],
    recommended_option: 'lunes',
    answer: 'no',
    answer_option: 'viernes',
    answered_by_name: 'Ana',
    answer_note: 'mejor antes',
    closed_at: null,
  });

  it('puts the pick first and the answer in words', () => {
    expect(brief.choices).toEqual(['El lunes', 'El viernes']);
    expect(decisionLine(brief, 'mine', '')).toBe('[Pedí decidir: «¿Cuándo publico?»; respondida: El viernes, por Ana («mejor antes»).]');
  });

  it('reads an answer in words as the words, neither yes nor no', () => {
    const inWords = briefOf({
      id: 'd3',
      question: '¿Subo el precio?',
      recommendation: 'Subirlo',
      options: null,
      recommended_option: null,
      answer: 'nota',
      answer_option: null,
      answered_by_name: 'Ana',
      answer_note: 'Sí, pero solo un 5 %',
      closed_at: null,
    });
    expect(inWords.answer).toEqual({ what: 'con sus palabras, ni sí ni no', by: 'Ana', note: 'Sí, pero solo un 5 %', inWords: true });
    expect(decisionLine(inWords, 'mine', '')).toBe('[Pedí decidir: «¿Subo el precio?»; respondida: con sus palabras, ni sí ni no, por Ana («Sí, pero solo un 5 %»).]');
    expect(brief.answer).not.toHaveProperty('inWords');
  });

  it('gives the id of a decision still waiting, so the agent can withdraw it', () => {
    const waiting = briefOf({ id: 'd2', question: '¿Publico?', recommendation: 'Sí', options: null, recommended_option: null, answer: null, answer_option: null, answered_by_name: null, answer_note: null, closed_at: null });
    expect(decisionLine(waiting, 'mine', '')).toBe('[Pedí decidir: «¿Publico?»; id d2; todavía sin responder.]');
    expect(decisionLine(waiting, 'quoted', '')).toBe('[Pregunta sobre la decisión «¿Publico?» (id d2; todavía sin responder). Opciones: «Sí», «No»; la primera es la recomendada.]');
  });

  it('reads the words of an answer as the answer, with what was chosen', () => {
    const said = (extra: object) =>
      toTurns([{ id: 'm', threadId: 't', authorKind: 'person', authorUserId: 'u', authorAgentId: null, authorName: 'Ana', parts: [{ type: 'decision_quote', decisionId: 'd1', question: '¿Cuándo publico?', answer: true, ...extra }, { type: 'text', text: 'Sin prisa' }], state: 'done', steps: [], createdAt: '' }], 'a', new Map([['d1', brief]]))[0]!.content;
    expect(said({})).toContain('[Responde a la decisión «¿Cuándo publico?» con sus palabras:]\n\nSin prisa');
    expect(said({ chose: 'El lunes' })).toContain('[Responde a la decisión «¿Cuándo publico?». Elige: «El lunes»:]');
    expect(said({})).not.toContain('Pregunta sobre');
  });

  it('reads its own card and a quoted decision into the turns', () => {
    const turns = toTurns(
      [
        { id: 'm1', threadId: 't', authorKind: 'person', authorUserId: 'u', authorAgentId: null, authorName: 'Ana', parts: [{ type: 'text', text: 'Hola' }], state: 'done', steps: [], createdAt: '' },
        { id: 'm2', threadId: 't', authorKind: 'agent', authorUserId: null, authorAgentId: 'a', authorName: 'Redes', parts: [{ type: 'text', text: 'Te pregunto.' }, { type: 'decision', decisionId: 'd1', question: '¿Cuándo publico?' }], state: 'done', steps: [], createdAt: '' },
        { id: 'm3', threadId: 't', authorKind: 'person', authorUserId: 'u', authorAgentId: null, authorName: 'Ana', parts: [{ type: 'decision_quote', decisionId: 'd1', question: '¿Cuándo publico?' }, { type: 'text', text: '¿Por qué?' }], state: 'done', steps: [], createdAt: '' },
      ],
      'a',
      new Map([['d1', brief]]),
    );
    expect(turns[1]!.content).toContain('[Pedí decidir: «¿Cuándo publico?»; respondida: El viernes');
    expect(turns[2]!.content).toMatch(/^Ana: \[Pregunta sobre la decisión «¿Cuándo publico\?» \(respondida: El viernes.*\n\n¿Por qué\?$/s);
  });

  it('reads a question about the block it proposed for its photo (card-screen.md, PR 2)', () => {
    const turns = toTurns(
      [
        {
          id: 'm1', threadId: 't', authorKind: 'person', authorUserId: 'u', authorAgentId: null, authorName: 'Ana',
          parts: [{ type: 'proposal_quote', agentId: 'a', title: 'Proveedores de la pulsera' }, { type: 'text', text: '¿Qué es esto?' }],
          state: 'done', steps: [], createdAt: '',
        },
      ],
      'a',
    );
    expect(turns[0]!.content).toBe('Ana: [Pregunta sobre el bloque «Proveedores de la pulsera» que propusiste para tu foto.]\n\n¿Qué es esto?');
  });
});

describe('the wake after an answer in words', () => {
  const b = (inWords: boolean) => ({
    id: 'd1',
    question: '¿Subo el precio?',
    choices: ['Subirlo', 'No'],
    answer: { what: inWords ? 'con sus palabras, ni sí ni no' : 'Subirlo', by: 'Ana', note: inWords ? 'Solo un 5 %' : null, ...(inWords ? { inWords: true as const } : {}) },
    closed: false,
  });

  it('tells the agent the words are the answer, and to ask again only for what is still the person’s', () => {
    expect(wakeLine([b(true)], false)).toContain('esas palabras son la respuesta: haz lo que dicen; solo si aún falta algo que esa persona decide, pide otra decisión');
    expect(wakeLine([b(false)], false)).not.toContain('esas palabras son la respuesta');
  });
});
