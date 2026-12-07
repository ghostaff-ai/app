import type { Decision } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import DecisionScreen from '@/app/(app)/decision/[id]';

const base: Decision = {
  id: 'd1',
  orgId: 'o1',
  recordId: 'finanzas-porkbun',
  sourcePath: 'por-decidir/finanzas-porkbun.yaml',
  area: 'finanzas',
  kind: 'quien-pago',
  question: '¿Quién pagó los 49,00 € a Porkbun del 12/11?',
  context: 'El extracto no dice quién.',
  proposedBy: 'finanzas',
  createdOn: '2026-11-17',
  ruleProposal: null,
  recommendation: 'Lo pagó la empresa',
  ifYes: 'Lo apunto como gasto de Ghostaff.',
  ifNo: 'Te pregunto quién lo pagó.',
  quote: 'PORKBUN LLC · ghostaff.ai renewal · 49,00 EUR',
  sources: [{ text: 'Extracto bunq, 12/11' }, { text: 'Factura', link: 'https://example.com/f.pdf' }],
  dueOn: null,
  options: [],
  recommendedOption: null,
  highStakes: false,
  agent: null,
  answer: null,
  closedAt: null,
};

let mockCurrent: { decision: Decision | null; streak: number | null } = { decision: base, streak: 6 };
const mockAnswer = jest.fn(async () => {});
const mockTakeBack = jest.fn(async () => {});

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: 'd1' }), router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-haptics', () => ({ notificationAsync: jest.fn(), NotificationFeedbackType: { Success: 'success' } }));
jest.mock('@/lib/hooks/useDecisions', () => ({
  useDecision: () => ({ ...mockCurrent, loading: false, error: null, answer: mockAnswer, takeBack: mockTakeBack }),
}));
const mockWrite = jest.fn(async (..._a: unknown[]) => ({ to: '/chat/g1', threadId: 'chat-1' }));
jest.mock('@/lib/writeAboutCard', () => ({ ...jest.requireActual('@/lib/writeAboutCard'), writeAboutCard: (...a: unknown[]) => mockWrite(...a) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'http://engine' }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', displayName: 'Álvaro' } }) }));
// The page that rides on the phone's keyboard, made visible to the test.
// What's under the answer has its own test (CardOrigin.test.tsx).
jest.mock('@/lib/hooks/useCardOrigin', () => ({ useCardOrigin: () => ({ view: null, error: null, photo: null, runs: [] }) }));
jest.mock('@/lib/keyboard', () => {
  const { View } = require('react-native');
  return {
    KeyboardForm: ({ children, footer }: { children: unknown; footer?: unknown }) => (
      <View>
        <View testID="keyboard-page">{children}</View>
        {footer ? <View testID="keyboard-footer">{footer}</View> : null}
      </View>
    ),
  };
});

describe('DecisionScreen', () => {
  beforeEach(() => {
    mockCurrent = { decision: base, streak: 6 };
    mockAnswer.mockClear();
    mockTakeBack.mockClear();
    mockPush.mockClear();
    mockWrite.mockClear();
  });

  it('lays out the five parts and puts the recommendation on the main button', async () => {
    await render(<DecisionScreen />);
    expect(screen.getByText('PORKBUN LLC · ghostaff.ai renewal · 49,00 EUR')).toBeTruthy();
    expect(screen.getByText('Extracto bunq, 12/11')).toBeTruthy();
    expect(screen.getByText('Lo apunto como gasto de Ghostaff.')).toBeTruthy();
    expect(screen.getByText('Te pregunto quién lo pagó.')).toBeTruthy();
    expect(screen.getByText('6 de 10 OK seguidos sin corregir a Finanzas en esto.')).toBeTruthy();
    // Everything that explains it is open: a headline alone can't be decided (card-screen.md, decision 1).
    expect(screen.getByText('El extracto no dice quién.')).toBeTruthy();
    expect(screen.queryByText('Todo el contexto')).toBeNull();

    await fireEvent.press(screen.getByText('Lo pagó la empresa'));
    expect(mockAnswer).toHaveBeenCalledWith({ answer: 'ok', note: '' });
  });

  // The note is typed at the bottom of the page: unless the page is a
  // KeyboardForm with the buttons as its footer, the keyboard covers the note
  // and the buttons, and you can't see what you type.
  it('rides the answer buttons on the keyboard, the decision scrolling above them', async () => {
    await render(<DecisionScreen />);
    expect(within(screen.getByTestId('keyboard-page')).getByText(base.question)).toBeTruthy();
    expect(within(screen.getByTestId('keyboard-footer')).getByText('Lo pagó la empresa')).toBeTruthy();
  });

  it('writes to the agent in your own words from the box above the answer, and opens its chat (card-screen.md, PR 3)', async () => {
    const decision = { ...base, agent: { id: 'g1', name: 'Finanzas', ghost: 'finanzas' } };
    mockCurrent = { decision, streak: 0 };
    await render(<DecisionScreen />);
    const footer = within(screen.getByTestId('keyboard-footer'));
    await fireEvent.changeText(footer.getByLabelText('Escríbele a Finanzas'), '¿De qué tarjeta salió?');
    expect(screen.getByTestId('note-hint')).toHaveTextContent('Envíaselo, o responde abajo y se lo lleva con tu respuesta.');
    await fireEvent.press(footer.getByLabelText('Enviar a Finanzas'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/chat/g1'));
    expect(mockWrite).toHaveBeenCalledWith({ url: 'http://engine' }, decision, '¿De qué tarjeta salió?');
    expect(mockAnswer).not.toHaveBeenCalled();
  });

  it('stays, saying why, when the words could not be sent', async () => {
    mockWrite.mockRejectedValueOnce(new Error('sin red'));
    mockCurrent = { decision: { ...base, agent: { id: 'g1', name: 'Finanzas', ghost: 'finanzas' } }, streak: 0 };
    await render(<DecisionScreen />);
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Finanzas'), 'Hola');
    await fireEvent.press(screen.getByLabelText('Enviar a Finanzas'));
    await waitFor(() => expect(screen.getByText('Algo ha fallado. Prueba otra vez.')).toBeTruthy());
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Escríbele a Finanzas').props.value).toBe('Hola');
  });

  it('has nowhere to send when no agent row asked: the words only go with the answer', async () => {
    await render(<DecisionScreen />);
    expect(screen.getByTestId('ask-agent')).toBeTruthy();
    expect(screen.queryByTestId('ask-send')).toBeNull();
  });

  it('offers no box once answered when there is no agent to write to', async () => {
    mockCurrent = {
      decision: { ...base, answer: { answer: 'ok', byName: 'Álvaro', at: '2026-11-17T10:00:00Z', note: null, signedText: null, source: 'app', option: null, writtenBackAt: null } },
      streak: 0,
    };
    await render(<DecisionScreen />);
    expect(screen.queryByTestId('ask-agent')).toBeNull();
  });

  it('shows the context directly for a decision written as prose, with OK', async () => {
    mockCurrent = { decision: { ...base, recommendation: null, ifYes: null, ifNo: null, quote: null, sources: [] }, streak: 0 };
    await render(<DecisionScreen />);
    expect(screen.getByText('El extracto no dice quién.')).toBeTruthy();
    expect(screen.getByText('OK')).toBeTruthy();
    expect(screen.queryByTestId('streak')).toBeNull();
  });

  it('lets you tell the agent something with the answer, and shows it once answered', async () => {
    await render(<DecisionScreen />);
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Finanzas'), 'Apúntalo a marketing');
    expect(screen.getByTestId('note-hint')).toHaveTextContent('Se lo lleva con tu respuesta.');
    await fireEvent.press(screen.getByText('Lo pagó la empresa'));
    expect(mockAnswer).toHaveBeenCalledWith({ answer: 'ok', note: 'Apúntalo a marketing' });

    mockCurrent = {
      decision: { ...base, answer: { answer: 'ok', byName: 'Álvaro', at: '2026-11-17T10:00:00Z', note: 'Apúntalo a marketing', signedText: null, source: 'app', option: null, writtenBackAt: null } },
      streak: 0,
    };
    await screen.rerender(<DecisionScreen />);
    expect(screen.getByText('Le dijiste: «Apúntalo a marketing»')).toBeTruthy();
    expect(screen.getByText('OK de Álvaro · Finanzas aún no lo ha recogido')).toBeTruthy();
  });

  it('lets whoever answered take it back until the agent has it', async () => {
    mockCurrent = {
      decision: { ...base, answer: { answer: 'ok', byName: 'Álvaro', at: '2026-11-17T10:00:00Z', note: null, signedText: null, source: 'app', option: null, writtenBackAt: null } },
      streak: 6,
    };
    await render(<DecisionScreen />);
    await fireEvent.press(screen.getByText('Cambiar la respuesta'));
    expect(mockTakeBack).toHaveBeenCalled();
  });

  it('keeps the answer once the agent has it', async () => {
    mockCurrent = {
      decision: { ...base, answer: { answer: 'ok', byName: 'Álvaro', at: '2026-11-17T10:00:00Z', note: null, signedText: null, source: 'app', option: null, writtenBackAt: '2026-11-17T10:05:00Z' } },
      streak: 7,
    };
    await render(<DecisionScreen />);
    expect(screen.queryByText('Cambiar la respuesta')).toBeNull();
  });
});
