import type { Block, ChatMessage } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
import { MessageView } from '@/components/chat/Message';

// An agent's message with blocks under its text (sede-and-trays.md, decision 7), drawn by the photo's pieces.
jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({}) }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));

const cohorts: Block = {
  kind: 'cohorts',
  title: 'Siguen jugando',
  unit: '%',
  period: 'mes',
  cohorts: [
    { label: 'oct 2026', values: [100, 41, 33] },
    { label: 'nov 2026', values: [100, 48] },
  ],
  highlight: null,
};
const figure: Block = { kind: 'figure', title: 'Jugadores', value: 1284, unit: null, change: null, period: null };

const said = (parts: ChatMessage['parts']): ChatMessage => ({
  id: 'm1',
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  authorName: 'Producto',
  parts,
  state: 'done',
  steps: [],
  createdAt: new Date().toISOString(),
});

describe('blocks in an agent’s message', () => {
  it('draws them under its text, inside its bubble, and says them to a screen reader', async () => {
    await render(<MessageView message={said([{ type: 'text', text: 'Noviembre aguanta mejor.' }, { type: 'blocks', blocks: [figure, cohorts] }])} mine={false} showAuthor names={[]} />);
    expect(screen.getByText('Noviembre aguanta mejor.')).toBeTruthy();
    expect(screen.getByTestId('message-blocks')).toBeTruthy();
    expect(screen.getByText('Jugadores')).toBeTruthy();
    expect(screen.getByText('Siguen jugando')).toBeTruthy();
    expect(screen.getByLabelText('Producto: Noviembre aguanta mejor., cifra «Jugadores», gráfico «Siguen jugando»', { exact: false })).toBeTruthy();
  });

  it('takes the bubble’s whole width, so a chart has room; a message without blocks sizes to its text', async () => {
    const { rerender } = await render(<MessageView message={said([{ type: 'text', text: 'Mira.' }, { type: 'blocks', blocks: [figure] }])} mine={false} showAuthor names={[]} />);
    const bubble = screen.getByLabelText('Producto: Mira., cifra «Jugadores»', { exact: false });
    expect(String(bubble.props.className)).toContain('self-stretch');
    expect(JSON.stringify(screen.toJSON())).toContain('"style":{"width":"88%","maxWidth":560}');
    await rerender(<MessageView message={said([{ type: 'text', text: 'Mira.' }])} mine={false} showAuthor names={[]} />);
    expect(String(screen.getByLabelText('Producto: Mira.', { exact: false }).props.className)).not.toContain('self-stretch');
    expect(JSON.stringify(screen.toJSON())).toContain('"style":{"maxWidth":"88%"}');
  });

  it('leaves out a kind this app doesn’t know, and an unknown part, drawing the rest', async () => {
    await render(
      <MessageView
        message={said([{ type: 'text', text: 'Hola.' }, { type: 'blocks', blocks: [{ kind: 'embudo', title: 'Ventas' }, figure] }, { type: 'mapa', puntos: [] }])}
        mine={false}
        showAuthor
        names={[]}
      />,
    );
    expect(screen.getByText('Hola.')).toBeTruthy();
    expect(screen.getByText('Jugadores')).toBeTruthy();
    expect(screen.queryByText('Ventas')).toBeNull();
  });

  it('a message with nothing drawn has no blocks', async () => {
    await render(<MessageView message={said([{ type: 'text', text: 'Hola.' }, { type: 'blocks', blocks: [{ kind: 'embudo' }] }])} mine={false} showAuthor names={[]} />);
    expect(screen.queryByTestId('message-blocks')).toBeNull();
  });
});
