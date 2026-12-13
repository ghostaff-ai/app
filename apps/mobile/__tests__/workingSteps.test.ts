import { type ChatMessage, legacyStep, type StepItem } from '@ghostaff/shared';
import { agentAtWork, isPausedReply, readSteps, teamAtWork, workingHeadline } from '@/components/chat/working/steps';

// What an agent's reply says it is doing (agent-working-look.md, decision 2).
// While it works the last step is what it does now. A message from before
// step_items kept «Escribiendo» last as a placeholder until a word was written,
// so read from its words the step it is on is the one before it; once done,
// the last item may be how long it took.

const words = (xs: string[]) => xs.map(legacyStep);
/** What readSteps says, in words. */
const said = (r: ReturnType<typeof readSteps>) => ({ now: r.now?.text ?? null, done: r.done.map((d) => d.text), took: r.took });

describe('readSteps', () => {
  it('is on its first step before any tool or word', () => {
    expect(said(readSteps(words(['Leyendo la conversación', 'Escribiendo']), 'working', false))).toEqual({
      now: 'Leyendo la conversación',
      done: [],
      took: null,
    });
  });

  it('is on the tool it ran last, with the steps before it done', () => {
    expect(said(readSteps(words(['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo']), 'working', false))).toEqual({
      now: 'Buscando en el correo',
      done: ['Leyendo la conversación'],
      took: null,
    });
  });

  it('is writing once a word is there', () => {
    expect(said(readSteps(words(['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo']), 'working', true))).toEqual({
      now: 'Escribiendo',
      done: ['Leyendo la conversación', 'Buscando en el correo'],
      took: null,
    });
  });

  it('takes a step that is not the engine\'s placeholder as it comes', () => {
    expect(readSteps(words(['Trabajando en ello: tardo unos minutos']), 'working', false).now?.text).toBe('Trabajando en ello: tardo unos minutos');
  });

  it('is thinking when nothing has been said yet', () => {
    expect(said(readSteps(words([]), 'working', false))).toEqual({ now: 'Pensando', done: [], took: null });
  });

  it('has every step done and how long it took once finished', () => {
    expect(said(readSteps(words(['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo', '9 s']), 'done', true))).toEqual({
      now: null,
      done: ['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo'],
      took: '9 s',
    });
  });

  it('leaves out a closing «Hecho», which the finished line already says', () => {
    expect(said(readSteps(words(['Trabajando en ello', 'Hecho']), 'done', true)).done).toEqual(['Trabajando en ello']);
  });
});

describe('workingHeadline', () => {
  it('says the step in the header, as «está escribiendo…» for a person', () => {
    expect(workingHeadline('Buscando en el correo')).toBe('buscando en el correo…');
    expect(workingHeadline('Trabajando en ello: tardo unos minutos')).toBe('trabajando en ello: tardo unos minutos…');
  });
});

describe('agentAtWork', () => {
  const msg = (over: Partial<ChatMessage>): ChatMessage => ({ ...base, ...over }) as ChatMessage;
  const base = { id: 'm', authorKind: 'agent', authorAgentId: 'a1', state: 'done', steps: [], parts: [] } as unknown as ChatMessage;

  it('says what the agent is doing in its latest working reply', () => {
    const messages = [
      msg({ id: '1', state: 'done', steps: ['Leyendo la conversación', 'Escribiendo', '3 s'] }),
      msg({ id: '2', state: 'working', steps: ['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo'] }),
    ];
    expect(agentAtWork(messages, 'a1')).toBe('buscando en el correo…');
  });

  it('says nothing when it is not working, or for another agent\'s reply', () => {
    expect(agentAtWork([msg({ state: 'done' })], 'a1')).toBeNull();
    expect(agentAtWork([msg({ state: 'working', authorAgentId: 'a2' })], 'a1')).toBeNull();
  });

  it('says it is writing once its reply has words', () => {
    const messages = [msg({ state: 'working', steps: ['Leyendo la conversación', 'Escribiendo'], parts: [{ type: 'text', text: 'Hola' }] as ChatMessage['parts'] })];
    expect(agentAtWork(messages, 'a1')).toBe('escribiendo…');
  });

  it('says nothing while its job is paused at its limit', () => {
    const paused = msg({ state: 'working', stepItems: [{ text: 'En pausa: sigo a las 13:41', kind: 'paused' }] });
    expect(agentAtWork([paused], 'a1')).toBeNull();
  });

  it('says nothing while its reply waits for an AI account to come back', () => {
    const paused = msg({ state: 'working', retryAt: '2026-12-13T08:00:00Z', steps: ['Las cuentas de IA han llegado a su límite. Te contesto mañana'] });
    expect(agentAtWork([paused], 'a1')).toBeNull();
  });
});

describe('teamAtWork', () => {
  const msg = (over: Partial<ChatMessage>): ChatMessage => ({ ...base, ...over }) as ChatMessage;
  const base = { id: 'm', authorKind: 'agent', authorAgentId: 'a1', authorName: 'Dirección', state: 'done', steps: [], parts: [] } as unknown as ChatMessage;

  it('says which agent works in the chat and what it is doing', () => {
    const messages = [
      msg({ id: '1', authorAgentId: 'a2', authorName: 'Finanzas', state: 'working', steps: ['Leyendo la conversación', 'Escribiendo'] }),
      msg({ id: '2', state: 'working', steps: ['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo'] }),
    ];
    expect(teamAtWork(messages)).toBe('Dirección: buscando en el correo…');
  });

  it('says nothing when no agent works, or one waits for an AI account', () => {
    expect(teamAtWork([msg({ state: 'done' }), { ...msg({}), authorKind: 'person', state: 'working' } as ChatMessage])).toBeNull();
    expect(teamAtWork([msg({ state: 'working', retryAt: '2026-12-13T08:00:00Z', steps: ['Te contesto mañana'] })])).toBeNull();
  });
});

describe('readSteps, with each step\'s kind', () => {
  const reading: StepItem = { text: 'Leyendo la conversación', kind: 'conversation' };
  const writing: StepItem = { text: 'Escribiendo', kind: 'writing' };
  const mail: StepItem = { text: 'Buscando en el correo', kind: 'mail', detail: 'facturas' };

  it('is on the tool it runs after writing a few words, not on writing', () => {
    const r = readSteps([reading, writing, mail], 'working', true);
    expect(r.now).toBe(mail);
    expect(r.done).toEqual([reading, writing]);
  });

  it('counts writing once, however often the words came between tools', () => {
    const r = readSteps([reading, writing, mail, writing, { text: '9 s', kind: 'took' }], 'done', true);
    expect(r.done).toEqual([reading, mail, writing]);
  });

  it('keeps how long it took and what each step looked at once done', () => {
    expect(readSteps([reading, mail, writing, { text: '9 s', kind: 'took' }], 'done', true)).toEqual({ now: null, done: [reading, mail, writing], took: '9 s' });
  });
});

describe('isPausedReply', () => {
  const msg = (over: Partial<ChatMessage>) => ({ state: 'working', steps: [], ...over }) as ChatMessage;

  it('is a reply waiting for an AI account, or a job paused at its limit', () => {
    expect(isPausedReply(msg({ retryAt: '2026-12-14T08:00:00Z' }))).toBe(true);
    expect(isPausedReply(msg({ steps: ['En pausa'], stepItems: [{ text: 'En pausa: sigo a las 13:41', kind: 'paused' }] }))).toBe(true);
  });

  it('is not one at work, nor one finished', () => {
    expect(isPausedReply(msg({ stepItems: [{ text: 'Buscando en el correo', kind: 'mail' }] }))).toBe(false);
    expect(isPausedReply(msg({ state: 'done', retryAt: '2026-12-14T08:00:00Z' }))).toBe(false);
  });
});
