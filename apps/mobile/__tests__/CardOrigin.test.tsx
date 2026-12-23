import type { Decision } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CardOrigin } from '@/components/card/CardOrigin';

// Under a card's answer, for whoever scrolls on (card-screen.md, PR 4): where it started, «Ver en el chat»,
// the photo a proposal would join and what the agent did lately.
const mockCardOrigin = jest.fn();
const mockDecisionMessage = jest.fn();
const mockGetAgentPhoto = jest.fn();
const mockListAgentRuns = jest.fn();
const mockPush = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { the: 'client' } }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    cardOrigin: (...a: unknown[]) => mockCardOrigin(...a),
    decisionMessage: (...a: unknown[]) => mockDecisionMessage(...a),
    getAgentPhoto: (...a: unknown[]) => mockGetAgentPhoto(...a),
    listAgentRuns: (...a: unknown[]) => mockListAgentRuns(...a),
  }),
);

const agent = { id: 'g1', name: 'Finanzas', ghost: 'finanzas' };
const decision = { id: 'd1', proposedBy: 'finanzas', agent, origin: { messageId: 'm2' } } as Decision;
const msg = (id: string, author: string, text: string) => ({
  id,
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'g1',
  authorName: author,
  parts: [{ type: 'text', text }],
  state: 'done',
  steps: [],
  createdAt: '2026-12-07T10:00:00Z',
});

beforeEach(() => {
  jest.clearAllMocks();
  mockDecisionMessage.mockResolvedValue(null);
  mockGetAgentPhoto.mockResolvedValue(null);
  mockListAgentRuns.mockResolvedValue([]);
});

describe('where a card came from', () => {
  it('finds the message of a work run that carries the decision', async () => {
    mockDecisionMessage.mockResolvedValue({ messageId: 'm2' });
    mockCardOrigin.mockResolvedValue({ threadId: 't1', messageId: 'm2', messages: [msg('m2', 'Finanzas', 'He cerrado noviembre.')] });
    await render(<CardOrigin card={{ ...decision, orgId: 'o', origin: null }} />);
    await waitFor(() => expect(screen.getByText('He cerrado noviembre.')).toBeTruthy());
    expect(mockDecisionMessage).toHaveBeenCalledWith({ the: 'client' }, 'o', 'd1');
    expect(screen.queryByText(/No sabemos/)).toBeNull();
  });

  it('shows the conversation up to the message that asked it, and opens the chat there', async () => {
    mockCardOrigin.mockResolvedValue({ threadId: 't1', messageId: 'm2', messages: [msg('m1', 'Ana', '¿Pagamos a Harinas Sur?'), msg('m2', 'Finanzas', 'Te lo dejo para decidir.')] });
    await render(<CardOrigin card={decision} />);
    await waitFor(() => expect(screen.getByText('¿Pagamos a Harinas Sur?')).toBeTruthy());
    expect(mockCardOrigin).toHaveBeenCalledWith({ the: 'client' }, { messageId: 'm2' });
    expect(screen.getByTestId('origin-message')).toHaveTextContent(/Te lo dejo para decidir\./);
    await fireEvent.press(screen.getByText('Ver en el chat'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/conversacion/[id]', params: { id: 't1', m: 'm2' } });
  });

  it('says it was asked in a conversation the person doesn’t see', async () => {
    mockCardOrigin.mockResolvedValue(null);
    await render(<CardOrigin card={decision} />);
    await waitFor(() => expect(screen.getByText('Finanzas lo pidió en una conversación que no ves.')).toBeTruthy());
    expect(screen.queryByText('Ver en el chat')).toBeNull();
  });

  it('says why when the conversation couldn’t be read', async () => {
    mockCardOrigin.mockRejectedValue(new Error('sin red'));
    await render(<CardOrigin card={decision} />);
    await waitFor(() => expect(screen.getByText(/No hemos podido leer de dónde viene/)).toBeTruthy());
  });

  it('a card with no known conversation says so, and points at the agent’s chat', async () => {
    await render(<CardOrigin card={{ ...decision, origin: null }} />);
    await waitFor(() => expect(screen.getByText('No sabemos en qué conversación surgió.')).toBeTruthy());
    expect(mockCardOrigin).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Abrir el chat de Finanzas'));
    expect(mockPush).toHaveBeenCalledWith('/chat/g1');
  });

  it('shows what the agent did lately', async () => {
    mockListAgentRuns.mockResolvedValue([{ id: 'r1', summary: 'Cuadré **noviembre**.\n\nDetalle', startedAt: '2026-12-06T08:00:00Z', finishedAt: '2026-12-06T08:05:00Z' }]);
    await render(<CardOrigin card={{ ...decision, origin: null }} />);
    await waitFor(() => expect(screen.getByText('Cuadré noviembre.')).toBeTruthy());
  });

  it('for a photo proposal, says it would be the first block when the photo has none', async () => {
    const proposal = { ...decision, origin: null, proposal: { agentId: 'g1', title: 'Pendiente', block: { kind: 'figure', title: 'Pendiente', value: 1 } } } as unknown as Decision;
    mockGetAgentPhoto.mockResolvedValue({ blocks: [], skipped: [], proposal: null, error: null });
    await render(<CardOrigin card={proposal} />);
    await waitFor(() => expect(screen.getByText('Aún no tiene ningún bloque: este sería el primero.')).toBeTruthy());
    expect(mockGetAgentPhoto).toHaveBeenCalledWith({ the: 'client' }, 'g1');
  });
});
