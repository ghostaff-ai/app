import type { Decision } from '@ghostaff/shared';
import { actionCardFromRow, type EngineAccess, proposalCardFromRow } from '@ghostaff/shared/services';
import { chatOf, writeAboutCard } from '@/lib/writeAboutCard';

// A card written about in the person's own words (card-screen.md, PR 3): the right quote, the right
// chat, and the agent asked to answer.
const mockAskAboutDecision = jest.fn();
const mockAskAboutProposal = jest.fn();
const mockPostMessage = jest.fn();
const mockLetAgentAnswer = jest.fn();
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
    expect(await writeAboutCard(engine, decision, 'Explícamelo')).toBe('/chat/g3');
    expect(mockAskAboutDecision).toHaveBeenCalledWith({ the: 'client' }, 'd1', 'Explícamelo');
    expect(mockLetAgentAnswer).toHaveBeenCalledWith(engine, 'chat-1');
  });

  it('quotes a photo proposal by its title in its agent’s chat', async () => {
    expect(await writeAboutCard(engine, proposal, '¿Qué es?')).toBe('/chat/g2');
    expect(mockAskAboutProposal).toHaveBeenCalledWith({ the: 'client' }, 'g2', 'Proveedores', '¿Qué es?');
  });

  it('writes about an action in the conversation its card is in, quoting it', async () => {
    expect(await writeAboutCard(engine, action, 'Mejor mañana')).toBe('/conversacion/t1');
    expect(mockPostMessage).toHaveBeenCalledWith({ the: 'client' }, 't1', 'Mejor mañana', action.question);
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
