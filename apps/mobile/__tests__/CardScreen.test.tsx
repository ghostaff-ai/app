import type { Decision } from '@ghostaff/shared';
import { actionCardFromRow, proposalCardFromRow } from '@ghostaff/shared/services';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { CardView } from '@/components/card/CardView';

// An agent's action and a photo's proposal on a screen of their own, laid out like a decision's
// (card-screen.md, PR 1): all of it open, a box to write to the agent above the answer (PR 3), the answer there too.
const action = actionCardFromRow(
  { id: 'a1', thread_id: 't1', agent_id: 'g1', agent_name: 'Redes', agent_ghost: 'redes', label: 'Publicar en Instagram', preview: 'texto: Hola a todos', created_at: '2026-12-02T10:00:00Z' },
  'o',
);
const proposal = proposalCardFromRow(
  {
    agent_id: 'g2',
    proposal: {
      title: 'Proveedores de la pulsera',
      why: 'Ver de un vistazo qué proveedor ha contestado.',
      block: { kind: 'series' as const, title: 'Proveedores de la pulsera', unit: null, shape: 'bars' as const, points: [['2026-11-10', 1]] as [string, number][] },
    },
    updated_at: '2026-12-02T08:45:00Z',
    agents: { name: 'Dirección', ghost: 'secretaria' },
  },
  'o',
);

let mockCard: { card: Decision | null | undefined; error: string | null } = { card: action, error: null };
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockAnswerCard = jest.fn(async () => {});
const mockInboxChanged = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a), back: () => mockBack() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-haptics', () => ({ notificationAsync: jest.fn(() => Promise.resolve()), NotificationFeedbackType: { Success: 'success' } }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'http://engine' }) }));
jest.mock('@/lib/hooks/useDecisions', () => ({ useCard: () => mockCard, inboxChanged: () => mockInboxChanged() }));
jest.mock('@/lib/answerCard', () => ({ ...jest.requireActual('@/lib/answerCard'), answerCard: (...a: unknown[]) => mockAnswerCard(...(a as [])) }));
const mockWrite = jest.fn(async (..._a: unknown[]) => ({ to: '/chat/g2', threadId: 'chat-2' }));
const mockAskToReply = jest.fn();
jest.mock('@/lib/writeAboutCard', () => ({
  ...jest.requireActual('@/lib/writeAboutCard'),
  writeAboutCard: (...a: unknown[]) => mockWrite(...a),
  askToReply: (...a: unknown[]) => mockAskToReply(...a),
}));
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

beforeEach(() => {
  jest.clearAllMocks();
  mockCard = { card: action, error: null };
});

describe('an action on its screen', () => {
  it('shows what it will do, and is written about in your own words, opening the conversation it came from', async () => {
    mockWrite.mockResolvedValueOnce({ to: '/conversacion/t1', threadId: 't1' });
    await render(<CardView kind="accion" id="a1" />);
    expect(screen.getByText('Publicar en Instagram')).toBeTruthy();
    expect(screen.getByText('texto: Hola a todos')).toBeTruthy();
    expect(screen.getByText('Al aprobarlo se hace enseguida y no se puede deshacer.')).toBeTruthy();
    const footer = within(screen.getByTestId('keyboard-footer'));
    await fireEvent.changeText(footer.getByLabelText('Escríbele a Redes'), 'Mejor mañana');
    await fireEvent.press(footer.getByLabelText('Enviar a Redes'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/conversacion/t1'));
    expect(mockWrite).toHaveBeenCalledWith({ url: 'http://engine' }, action, 'Mejor mañana');
    expect(mockAnswerCard).not.toHaveBeenCalled();
  });

  it('posts the words first when answered with them, and asks the agent to reply once the answer is in', async () => {
    const order: string[] = [];
    mockWrite.mockImplementationOnce(async () => {
      order.push('write');
      return { to: '/conversacion/t1', threadId: 't1' };
    });
    mockAnswerCard.mockImplementationOnce(async () => {
      order.push('answer');
    });
    mockAskToReply.mockImplementationOnce(() => {
      order.push('reply');
    });
    await render(<CardView kind="accion" id="a1" />);
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Redes'), 'Hazlo ya');
    await fireEvent.press(screen.getByTestId('card-ok'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(order).toEqual(['write', 'answer', 'reply']);
    expect(mockWrite).toHaveBeenCalledWith({ url: 'http://engine' }, action, 'Hazlo ya', { reply: false });
    expect(mockAskToReply).toHaveBeenCalledWith({ url: 'http://engine' }, 't1');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('is approved there, the deck told, and goes back', async () => {
    await render(<CardView kind="accion" id="a1" />);
    await fireEvent.press(screen.getByTestId('card-ok'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockAnswerCard).toHaveBeenCalledWith({ url: 'http://engine' }, action, 'ok');
    expect(mockInboxChanged).toHaveBeenCalled();
  });

  it('stays, saying why, when the answer fails', async () => {
    mockAnswerCard.mockRejectedValueOnce(new Error('sin red'));
    await render(<CardView kind="accion" id="a1" />);
    await fireEvent.press(screen.getByTestId('card-no'));
    await waitFor(() => expect(screen.getByText('Algo ha fallado. Prueba otra vez.')).toBeTruthy());
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('words sent with an answer that fails', () => {
  it('still has the agent answer the words already in the chat', async () => {
    mockAnswerCard.mockRejectedValueOnce(new Error('sin red'));
    mockWrite.mockResolvedValueOnce({ to: '/conversacion/t1', threadId: 't1' });
    await render(<CardView kind="accion" id="a1" />);
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Redes'), 'Hazlo ya');
    await fireEvent.press(screen.getByTestId('card-ok'));
    await waitFor(() => expect(screen.getByText('Algo ha fallado. Prueba otra vez.')).toBeTruthy());
    expect(mockAskToReply).toHaveBeenCalledWith({ url: 'http://engine' }, 't1');
  });
});

describe('an approved action that failed', () => {
  it('says what went wrong, offers no second try, and tells the deck', async () => {
    const { ActionFailed } = jest.requireActual('@/lib/answerCard');
    mockAnswerCard.mockRejectedValueOnce(new ActionFailed('Gmail no deja enviar desde esta cuenta'));
    await render(<CardView kind="accion" id="a1" />);
    await fireEvent.press(screen.getByTestId('card-ok'));
    await waitFor(() => expect(screen.getByText('Se intentó y no salió: Gmail no deja enviar desde esta cuenta')).toBeTruthy());
    expect(screen.queryByTestId('card-ok')).toBeNull();
    expect(mockInboxChanged).toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('a photo proposal on its screen', () => {
  it('asks in plain words, draws the block under the question with why, and says what adding it does', async () => {
    mockCard = { card: proposal, error: null };
    await render(<CardView kind="foto" id="g2" />);
    expect(screen.getByText('¿Quieres ver «Proveedores de la pulsera» en la ficha de Dirección?')).toBeTruthy();
    expect(screen.getByText(/Si lo añades, este bloque se queda en la ficha de Dirección/)).toBeTruthy();
    expect(screen.getByTestId('photo-series')).toBeTruthy();
    expect(screen.getByText('Ver de un vistazo qué proveedor ha contestado.')).toBeTruthy();
    expect(screen.getByTestId('card-ok')).toHaveTextContent('Añadir');
    expect(screen.getByTestId('card-no')).toHaveTextContent('Ahora no');
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Dirección'), '¿Qué es esto?');
    await fireEvent.press(screen.getByLabelText('Enviar a Dirección'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/chat/g2'));
    expect(mockWrite).toHaveBeenCalledWith({ url: 'http://engine' }, proposal, '¿Qué es esto?');
  });
});

describe('a card that no longer waits', () => {
  it('says so instead of offering an answer', async () => {
    mockCard = { card: null, error: null };
    await render(<CardView kind="foto" id="g2" />);
    expect(screen.getByText('Ya no está pendiente')).toBeTruthy();
    expect(screen.queryByTestId('card-ok')).toBeNull();
  });
});
