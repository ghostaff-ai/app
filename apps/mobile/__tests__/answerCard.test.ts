import type { Decision } from '@ghostaff/shared';
import { actionCardFromRow, type EngineAccess, proposalCardFromRow } from '@ghostaff/shared/services';
import { ActionFailed, answerCard } from '@/lib/answerCard';

// One way to answer a card, for the deck and for the card's own screen (card-screen.md, PR 1).
const mockAnswerDecision = jest.fn();
const mockDecisionAnswered = jest.fn();
const mockDecideAction = jest.fn();
const mockAnswerPhotoProposal = jest.fn();
const mockTrack = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { the: 'client' } }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      answerDecision: (...a: unknown[]) => mockAnswerDecision(...a),
      decisionAnswered: (...a: unknown[]) => mockDecisionAnswered(...a),
      decideAction: (...a: unknown[]) => mockDecideAction(...a),
      answerPhotoProposal: (...a: unknown[]) => mockAnswerPhotoProposal(...a),
      trackEvent: async (...a: unknown[]) => void mockTrack(...a),
    },
    { real: ['actionCardFromRow', 'proposalCardFromRow'] },
  ),
);

// Only passed through: the engine's calls are faked.
const engine = { url: 'http://engine' } as EngineAccess;
const action = actionCardFromRow(
  { id: 'a1', thread_id: 't1', agent_id: 'g1', agent_name: 'Redes', agent_ghost: 'redes', label: 'Publicar', preview: 'texto', created_at: '2026-12-02T10:00:00Z' },
  'o',
);
const proposal = proposalCardFromRow(
  { agent_id: 'g1', proposal: { title: 'Proveedores', why: null, block: { kind: 'series' as const, title: 'Proveedores', unit: null, shape: 'bars' as const, points: [] as [string, number][] } }, updated_at: '2026-12-02T08:45:00Z', agents: { name: 'Dirección', ghost: 'secretaria' } },
  'o',
);
const decision = { ...action, id: 'd1', kind: 'gasto', action: undefined } as Decision;

beforeEach(() => {
  jest.clearAllMocks();
  mockDecideAction.mockResolvedValue({ status: 'done', result: 'Enviado' });
  mockAnswerDecision.mockResolvedValue({ ...decision, answer: null });
  mockDecisionAnswered.mockResolvedValue(undefined);
});

describe('answering a card', () => {
  it('runs an action through the engine: approve or reject', async () => {
    await answerCard(engine, action, 'ok');
    await answerCard(engine, action, 'no');
    expect(mockDecideAction.mock.calls).toEqual([
      [engine, 'a1', 'approve'],
      [engine, 'a1', 'reject'],
    ]);
  });

  it('adds or turns down a photo proposal through the engine, by its title', async () => {
    await answerCard(engine, proposal, 'ok');
    await answerCard(engine, proposal, 'no');
    expect(mockAnswerPhotoProposal.mock.calls).toEqual([
      [engine, 'g1', 'Proveedores', 'add'],
      [engine, 'g1', 'Proveedores', 'decline'],
    ]);
    // And is counted, never which one (usage-data.md).
    expect(mockTrack.mock.calls.map((c) => c.slice(1))).toEqual([
      [proposal.orgId, 'widget_answered', { answer: 'add' }],
      [proposal.orgId, 'widget_answered', { answer: 'decline' }],
    ]);
  });

  it('tells the engine of a decision answered, and of nothing else', async () => {
    await answerCard(engine, decision, 'ok');
    await answerCard(engine, action, 'ok');
    expect(mockDecisionAnswered.mock.calls).toEqual([[engine, 'd1']]);
  });

  it('answers a decision in the database, with the option when there is one', async () => {
    await answerCard(engine, decision, 'ok');
    await answerCard(engine, decision, 'ok', 'jueves');
    expect(mockAnswerDecision.mock.calls).toEqual([
      [{ the: 'client' }, { decisionId: 'd1', answer: 'ok' }],
      [{ the: 'client' }, { decisionId: 'd1', option: 'jueves' }],
    ]);
  });

  it('takes a decision’s note and a rule’s signed text with the answer', async () => {
    await answerCard(engine, decision, 'no', undefined, { note: 'Mejor en enero' });
    await answerCard(engine, { ...decision, kind: 'regla' }, 'ok', undefined, { signedText: 'Nunca más de 50 €' });
    expect(mockAnswerDecision.mock.calls).toEqual([
      [{ the: 'client' }, { decisionId: 'd1', answer: 'no', note: 'Mejor en enero' }],
      [{ the: 'client' }, { decisionId: 'd1', answer: 'ok', signedText: 'Nunca más de 50 €' }],
    ]);
  });

  it('says so when an approved action ran and failed, with what went wrong', async () => {
    mockDecideAction.mockResolvedValueOnce({ status: 'failed', result: 'Gmail no deja enviar desde esta cuenta' });
    const failed = answerCard(engine, action, 'ok');
    await expect(failed).rejects.toBeInstanceOf(ActionFailed);
    await expect(failed).rejects.toThrow('Se intentó y no salió: Gmail no deja enviar desde esta cuenta');
  });

  it('says so when an action or a proposal is answered without a session', async () => {
    await expect(answerCard(null, action, 'ok')).rejects.toThrow('No hay sesión: vuelve a entrar.');
    await expect(answerCard(null, proposal, 'ok')).rejects.toThrow('No hay sesión: vuelve a entrar.');
    expect(mockDecideAction).not.toHaveBeenCalled();
  });
});
