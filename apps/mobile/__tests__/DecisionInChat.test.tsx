import type { Decision } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { DecisionInChat, DecisionQuote, DecisionsInChat } from '@/components/chat/DecisionInChat';

const base: Decision = {
  id: 'd1',
  orgId: 'o',
  recordId: 'redes-x',
  sourcePath: 'por-decidir/redes-x.yaml',
  area: 'marketing',
  kind: 'cuando-publicar',
  question: '¿Cuándo publico?',
  context: 'ctx',
  proposedBy: 'redes',
  createdOn: '2026-11-25',
  ruleProposal: null,
  recommendation: 'El lunes',
  ifYes: null,
  ifNo: null,
  quote: null,
  sources: [],
  dueOn: null,
  options: [
    { id: 'lunes', text: 'El lunes' },
    { id: 'viernes', text: 'El viernes' },
  ],
  recommendedOption: 'lunes',
  highStakes: false,
  agent: { id: 'a1', name: 'Redes', ghost: 'redes' },
  answer: null,
  closedAt: null,
};

let mockDecision: Decision | null = base;
const mockAnswer = jest.fn(async () => {});
const mockTakeBack = jest.fn(async () => {});
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn(), navigate: jest.fn() } }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { displayName: 'Ana' } }) }));
jest.mock('@/components/card/CardMedia', () => ({ CardMediaView: () => null }));
jest.mock('expo-haptics', () => ({ notificationAsync: jest.fn(), NotificationFeedbackType: { Success: 'success' } }));
jest.mock('@/lib/hooks/useDecisions', () => ({
  useDecision: () => ({ decision: mockDecision, loading: false, error: null, answer: mockAnswer, takeBack: mockTakeBack }),
}));

describe('a decision in the agent\'s message', () => {
  beforeEach(() => {
    mockDecision = base;
    mockAnswer.mockClear();
  });

  it('answers with one of its options, here as in the deck', async () => {
    await render(<DecisionInChat part={{ type: 'decision', decisionId: 'd1', question: '¿Cuándo publico?' }} writing={false} />);
    await fireEvent.press(screen.getByTestId('chat-choice-viernes'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ option: 'viernes' }));
  });

  it('says what was answered once it is', async () => {
    mockDecision = {
      ...base,
      answer: { answer: 'no', option: 'viernes', byName: 'Ana', at: '2026-11-25T10:00:00Z', note: null, signedText: null, source: 'app', writtenBackAt: null },
    };
    await render(<DecisionInChat part={{ type: 'decision', decisionId: 'd1', question: '¿Cuándo publico?' }} writing={false} />);
    expect(screen.getByTestId('chat-decision-answered')).toHaveTextContent(/Elegiste: El viernes/);
    expect(screen.queryByTestId('chat-choice-lunes')).toBeNull();
  });

  it('sends a high-stakes one to its own screen, with the pick hidden', async () => {
    mockDecision = { ...base, highStakes: true };
    await render(<DecisionInChat part={{ type: 'decision', decisionId: 'd1', question: '¿Cuándo publico?' }} writing={false} />);
    expect(screen.getByText('Elegir')).toBeTruthy();
    expect(screen.queryByTestId('chat-choice-lunes')).toBeNull();
  });

  const part = { type: 'decision' as const, decisionId: 'd1', question: '¿Cuándo publico?' };
  const answered = (over: Partial<NonNullable<Decision['answer']>> = {}) => ({
    ...base,
    answer: { answer: 'no' as const, option: 'viernes', byName: 'Ana', at: '2026-11-25T10:00:00Z', note: null, signedText: null, source: 'app' as const, writtenBackAt: null, ...over },
  });

  it('shows the context and what each answer does', async () => {
    mockDecision = { ...base, options: [{ id: 'lunes', text: 'El lunes', if: 'Sale con el mercado.' }, { id: 'viernes', text: 'El viernes' }] };
    await render(<DecisionInChat part={part} writing={false} />);
    expect(screen.getByTestId('chat-decision-context')).toHaveTextContent('ctx');
    expect(screen.getByText('Sale con el mercado.')).toBeTruthy();
  });

  it('takes the answer back for 30 seconds, while the agent does not have it, and only yours', async () => {
    const at = new Date().toISOString();
    mockDecision = answered({ at });
    const view = await render(<DecisionInChat part={part} writing={false} />);
    await fireEvent.press(screen.getByTestId('chat-decision-undo'));
    await waitFor(() => expect(mockTakeBack).toHaveBeenCalled());
    mockDecision = answered({ at, writtenBackAt: at });
    await view.rerender(<DecisionInChat part={part} writing={false} />);
    expect(screen.queryByTestId('chat-decision-undo')).toBeNull();
    mockDecision = answered({ at: new Date(Date.now() - 31_000).toISOString() });
    await view.rerender(<DecisionInChat part={part} writing={false} />);
    expect(screen.queryByTestId('chat-decision-undo')).toBeNull();
    mockDecision = answered({ at, byName: 'Bea' });
    await view.rerender(<DecisionInChat part={part} writing={false} />);
    expect(screen.queryByTestId('chat-decision-undo')).toBeNull();
    expect(screen.getByTestId('chat-decision-answered')).toHaveTextContent(/Bea eligió: El viernes/);
  });

  it('offers to answer in words only to who may write, and never on a high-stakes one', async () => {
    const onWords = jest.fn();
    const view = await render(<DecisionInChat part={part} writing={false} onWords={onWords} />);
    await fireEvent.press(screen.getByTestId('chat-decision-words'));
    expect(onWords).toHaveBeenCalledWith(base);
    await view.rerender(<DecisionInChat part={part} writing={false} />);
    expect(screen.queryByTestId('chat-decision-words')).toBeNull();
    mockDecision = { ...base, highStakes: true };
    await view.rerender(<DecisionInChat part={part} writing={false} onWords={onWords} />);
    expect(screen.queryByTestId('chat-decision-words')).toBeNull();
  });

  it('draws three of a message and leads to Decisiones for the rest', async () => {
    await render(<DecisionsInChat parts={['a', 'b', 'c', 'd', 'e'].map((decisionId) => ({ ...part, decisionId }))} writing={false} />);
    expect(screen.getAllByTestId('chat-decision')).toHaveLength(3);
    expect(screen.getByText('Ver las otras 2 en Decisiones')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chat-decisions-more'));
    expect(router.navigate).toHaveBeenCalledWith('/decisiones');
  });
});

describe('the decision above a person\'s words', () => {
  it('says whether they ask about it or answer it, and what they chose', async () => {
    const part = { type: 'decision_quote' as const, decisionId: 'd1', question: '¿Cuándo publico?' };
    await render(<DecisionQuote part={part} />);
    expect(screen.getByText('Sobre la decisión')).toBeTruthy();
    await render(<DecisionQuote part={{ ...part, answer: true, chose: 'El viernes' }} />);
    expect(screen.getByText('Respuesta a la decisión')).toBeTruthy();
    expect(screen.getByText('Elegido: El viernes')).toBeTruthy();
  });
});
