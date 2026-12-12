import type { ChatMessage } from '@ghostaff/shared';
import { agentAtWork, readSteps, teamAtWork, workingHeadline } from '@/components/chat/working/steps';

// What an agent's reply says it is doing (agent-working-look.md, decision 2).
// While it works the engine keeps «Escribiendo» last as a placeholder
// (apps/engine/src/chat.ts), so the step it is on is the one before it until
// a word is written; once done, the last item may be how long it took.

describe('readSteps', () => {
  it('is on its first step before any tool or word', () => {
    expect(readSteps(['Leyendo la conversación', 'Escribiendo'], 'working', false)).toEqual({
      now: 'Leyendo la conversación',
      done: [],
      took: null,
    });
  });

  it('is on the tool it ran last, with the steps before it done', () => {
    expect(readSteps(['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo'], 'working', false)).toEqual({
      now: 'Buscando en el correo',
      done: ['Leyendo la conversación'],
      took: null,
    });
  });

  it('is writing once a word is there', () => {
    expect(readSteps(['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo'], 'working', true)).toEqual({
      now: 'Escribiendo',
      done: ['Leyendo la conversación', 'Buscando en el correo'],
      took: null,
    });
  });

  it('takes a step that is not the engine\'s placeholder as it comes', () => {
    expect(readSteps(['Trabajando en ello: tardo unos minutos'], 'working', false).now).toBe('Trabajando en ello: tardo unos minutos');
  });

  it('is thinking when nothing has been said yet', () => {
    expect(readSteps([], 'working', false)).toEqual({ now: 'Pensando', done: [], took: null });
  });

  it('has every step done and how long it took once finished', () => {
    expect(readSteps(['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo', '9 s'], 'done', true)).toEqual({
      now: null,
      done: ['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo'],
      took: '9 s',
    });
  });

  it('leaves out a closing «Hecho», which the finished line already says', () => {
    expect(readSteps(['Trabajando en ello', 'Hecho'], 'done', true).done).toEqual(['Trabajando en ello']);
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
