import type { ChatMessage } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
import { MessageView } from '@/components/chat/Message';

// A hand-off's message in the chat: the card takes the place of its text part, which is there only for builds that
// do not know the card, and the bubble still says why to a screen reader.

jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));

const MOTIVO = 'Inicia sesión en Mercor para enviar tu candidatura';
const message: ChatMessage = {
  id: 'm1',
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  authorName: 'Empleo',
  parts: [
    { type: 'text', text: `${MOTIVO}\n\nSi no ves el botón para abrirlo, actualiza la app de Ghostaff.` },
    {
      type: 'navegador',
      handoffId: 'h1',
      motivo: MOTIVO,
      personId: 'u1',
      personName: 'Beto',
      status: 'waiting',
      openBy: new Date(Date.now() + 10 * 60_000).toISOString(),
      controlUntil: null,
    },
  ],
  state: 'done',
  steps: [],
  createdAt: new Date().toISOString(),
};

it('shows the card, not its text part', async () => {
  await render(<MessageView message={message} mine={false} showAuthor names={[]} me="u1" />);
  expect(screen.getByRole('button', { name: 'Abrir navegador' })).toBeOnTheScreen();
  expect(screen.getByText(MOTIVO)).toBeOnTheScreen();
  expect(screen.queryByText(/actualiza la app/)).toBeNull();
});

it('its bubble tells a screen reader the motivo', async () => {
  await render(<MessageView message={message} mine={false} showAuthor names={[]} me="u1" />);
  expect(screen.getByLabelText(`Empleo: ${MOTIVO}`, { exact: false })).toBeOnTheScreen();
});
