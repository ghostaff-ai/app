import type { Decision } from '@ghostaff/shared';
import { actionCardFromRow, type EngineAccess, proposalCardFromRow } from '@ghostaff/shared/services';
import { onReplyFailed } from '@/lib/replyFailures';
import { onOutbox } from '@/lib/outbox';
import { answerWithWords, chatOf, sendAboutCard, writeAboutCard } from '@/lib/writeAboutCard';

// A card written about in the person's own words (card-screen.md, PR 3): the right quote, the right
// chat, and the agent asked to answer.
const mockAskAboutDecision = jest.fn();
const mockAskAboutProposal = jest.fn();
const mockPostMessage = jest.fn();
const mockLetAgentAnswer = jest.fn();
const mockAnswerCard = jest.fn(async (..._a: unknown[]) => {});
jest.mock('@/lib/answerCard', () => ({ answerCard: (...a: unknown[]) => mockAnswerCard(...a) }));
jest.mock('@/lib/supabase', () => ({ supabase: { the: 'client' } }));
jest.mock('@/lib/hooks/useChat', () => ({ letAgentAnswer: (...a: unknown[]) => mockLetAgentAnswer(...a) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      askAboutDecision: (...a: unknown[]) => mockAskAboutDecision(...a),
      askAboutProposal: (...a: unknown[]) => mockAskAboutProposal(...a),
      postMessage: (...a: unknown[]) => mockPostMessage(...a),
    },
    { real: ['actionCardFromRow', 'proposalCardFromRow'] },
  ),
);

const engine = { url: 'http://engine' } as EngineAccess;
const action = actionCardFromRow(
  { id: 'a1', thread_id: 't1', agent_id: 'g1', agent_name: 'Redes', agent_ghost: 'redes', label: 'Publicar', preview: 'texto', created_at: '2026-12-02T10:00:00Z' },
  'o',
);
const proposal = proposalCardFromRow(
  { agent_id: 'g2', proposal: { title: 'Proveedores', why: null, block: { kind: 'series' as const, title: 'Proveedores', unit: null, shape: 'bars' as const, points: [] as [string, number][] } }, updated_at: '2026-12-02T08:45:00Z', agents: { name: 'Dirección', ghost: 'secretaria' } },
  'o',
);
const decision = { id: 'd1', question: '¿Pago?', agent: { id: 'g3', name: 'Finanzas', ghost: 'finanzas' } } as Decision;

beforeEach(() => {
  jest.clearAllMocks();
  for (const m of [mockAskAboutDecision, mockAskAboutProposal, mockPostMessage]) m.mockResolvedValue({ threadId: 'chat-1' });
});

describe('writing about a card', () => {
  it('quotes a decision in its agent’s chat and opens that chat', async () => {
    expect(await writeAboutCard(engine, decision, 'Explícamelo')).toEqual({ to: '/chat/g3', threadId: 'chat-1' });
    expect(mockAskAboutDecision).toHaveBeenCalledWith({ the: 'client' }, 'd1', 'Explícamelo');
    expect(mockLetAgentAnswer).toHaveBeenCalledWith(engine, 'chat-1', expect.any(Function));
  });

  it('quotes a photo proposal by its title in its agent’s chat', async () => {
    expect((await writeAboutCard(engine, proposal, '¿Qué es?')).to).toBe('/chat/g2');
    expect(mockAskAboutProposal).toHaveBeenCalledWith({ the: 'client' }, 'g2', 'Proveedores', '¿Qué es?');
  });

  it('writes about an action in the conversation its card is in, quoting it', async () => {
    expect((await writeAboutCard(engine, action, 'Mejor mañana')).to).toBe('/conversacion/t1');
    expect(mockPostMessage).toHaveBeenCalledWith({ the: 'client' }, 't1', 'Mejor mañana', action.question);
  });

  it('posts without asking the agent yet when the words go with an answer', async () => {
    await writeAboutCard(engine, decision, 'Con esto', { reply: false });
    expect(mockAskAboutDecision).toHaveBeenCalled();
    expect(mockLetAgentAnswer).not.toHaveBeenCalled();
  });

  it('tells the chat when the agent couldn’t be asked, even before it listens', async () => {
    await writeAboutCard(engine, decision, 'Hola');
    const fail = mockLetAgentAnswer.mock.calls[0]![2] as (e: string) => void;
    fail('El agente no ha podido contestar ahora.');
    const heard: string[] = [];
    const stop = onReplyFailed('chat-1', (m) => heard.push(m));
    expect(heard).toEqual(['El agente no ha podido contestar ahora.']);
    fail('Otra vez');
    expect(heard).toEqual(['El agente no ha podido contestar ahora.', 'Otra vez']);
    stop();
  });

  it('has no one to write to when no agent row asked, and sends nothing', async () => {
    const orphan = { ...decision, agent: null };
    expect(chatOf(orphan)).toBeNull();
    await expect(writeAboutCard(engine, orphan, 'Hola')).rejects.toThrow();
    expect(mockAskAboutDecision).not.toHaveBeenCalled();
  });

  it('lets the error through when the message could not be written, and asks no one', async () => {
    mockAskAboutDecision.mockRejectedValueOnce(new Error('sin red'));
    await expect(writeAboutCard(engine, decision, 'Hola')).rejects.toThrow('sin red');
    expect(mockLetAgentAnswer).not.toHaveBeenCalled();
  });
});

describe('answering with your words', () => {
  it('gives a decision its words as the note, without posting them', async () => {
    await answerWithWords(engine, decision, 'no', undefined, { note: '  Mejor en enero ' });
    expect(mockAnswerCard).toHaveBeenCalledWith(engine, decision, 'no', undefined, { note: 'Mejor en enero' });
    expect(mockAskAboutDecision).not.toHaveBeenCalled();
  });

  it('posts an action’s words first, quoting it, then answers, then asks the agent to reply', async () => {
    const order: string[] = [];
    mockPostMessage.mockImplementationOnce(async () => (order.push('post'), { threadId: 't1' }));
    mockAnswerCard.mockImplementationOnce(async () => void order.push('answer'));
    mockLetAgentAnswer.mockImplementationOnce(() => void order.push('reply'));
    await answerWithWords(engine, action, 'ok', undefined, { note: 'Mejor mañana' });
    expect(order).toEqual(['post', 'answer', 'reply']);
    expect(mockPostMessage).toHaveBeenCalledWith({ the: 'client' }, 't1', 'Mejor mañana', 'Publicar');
  });

  it('still has the agent answer the words already posted when the answer fails', async () => {
    mockAnswerCard.mockRejectedValueOnce(new Error('caído'));
    await expect(answerWithWords(engine, proposal, 'no', undefined, { note: 'No me convence' })).rejects.toThrow('caído');
    expect(mockLetAgentAnswer).toHaveBeenCalledWith(engine, 'chat-1', expect.any(Function));
  });
});

describe('sendAboutCard: the chat opens at once (AGENTS.md, «It feels instant»)', () => {
  const draft = (chat: string) => `me:o:${chat}`;
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('gives the chat to open before the words are stored, shown there as being sent, then asks the agent', async () => {
    let store: (m: unknown) => void = () => {};
    mockAskAboutDecision.mockReturnValue(new Promise((r) => (store = r)));
    const seen: string[][] = [];
    const stop = onOutbox('agent:g3', { changed: (items) => seen.push(items.map((i) => i.body)), arrived: () => {}, failed: () => {} });
    expect(sendAboutCard(engine, decision, '¿Seguro?', draft)).toBe('/chat/g3');
    expect(mockAskAboutDecision).toHaveBeenCalledWith({ the: 'client' }, 'd1', '¿Seguro?');
    expect(seen.at(-1)).toEqual(['¿Seguro?']);
    expect(mockLetAgentAnswer).not.toHaveBeenCalled();
    store({ threadId: 'chat-1' });
    await settle();
    expect(seen.at(-1)).toEqual([]);
    expect(mockLetAgentAnswer).toHaveBeenCalledWith(engine, 'chat-1', expect.any(Function));
    stop();
  });

  it("sends an action's words to the conversation it came from, and a proposal's to its agent", () => {
    expect(sendAboutCard(engine, action, 'Mejor mañana', draft)).toBe('/conversacion/t1');
    expect(mockPostMessage).toHaveBeenCalledWith({ the: 'client' }, 't1', 'Mejor mañana', action.question);
    expect(sendAboutCard(engine, proposal, '¿Qué es?', draft)).toBe('/chat/g2');
    expect(mockAskAboutProposal).toHaveBeenCalledWith({ the: 'client' }, 'g2', 'Proveedores', '¿Qué es?');
  });

  it('says so in the chat when they fail, even if it is not listening yet, and gives them back to its box', async () => {
    mockAskAboutDecision.mockRejectedValue(new Error('sin red'));
    sendAboutCard(engine, decision, '¿Seguro?', draft);
    await settle();
    const failed = jest.fn();
    onOutbox('agent:g3', { changed: () => {}, arrived: () => {}, failed });
    expect(failed).toHaveBeenCalledWith(expect.stringContaining('No se ha enviado «¿Seguro?»'));
    expect(require('@/lib/drafts').peekDraft('me:o:agent:g3')).toBe('¿Seguro?');
    expect(mockLetAgentAnswer).not.toHaveBeenCalled();
  });

  it('is null when no one asked: nowhere to write', () => {
    expect(sendAboutCard(engine, { ...decision, agent: null } as Decision, 'Hola', draft)).toBeNull();
  });
});
