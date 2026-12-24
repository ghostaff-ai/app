import type { ChatMessage } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { MessageView } from '@/components/chat/Message';

// The record's files an agent's answer comes from (agent-memory.md decision 17), under its text, each opening in Cerebro.
jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({}) }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));

const said = (parts: ChatMessage['parts']): ChatMessage => ({
  id: 'm1',
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  authorName: 'Dirección',
  parts,
  state: 'done',
  steps: [],
  createdAt: new Date().toISOString(),
});

beforeEach(() => (router.push as jest.Mock).mockReset());

describe('the sources of an agent’s answer', () => {
  it('lists each file under the text, opening it in Cerebro, and says them to a screen reader', async () => {
    await render(
      <MessageView
        message={said([{ type: 'text', text: '41,20 € en nube.' }, { type: 'sources', paths: ['contabilidad/mis facturas/2026.beancount', 'README.md'] }])}
        mine={false}
        showAuthor
        names={[]}
      />,
    );
    expect(screen.getByText('Sale de')).toBeTruthy();
    expect(screen.getByText('2026.beancount')).toBeTruthy();
    expect(screen.getByText('contabilidad/mis facturas')).toBeTruthy();
    expect(screen.getByLabelText('Dirección: 41,20 € en nube., contabilidad/mis facturas/2026.beancount, README.md', { exact: false })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Abrir contabilidad/mis facturas/2026.beancount'));
    await fireEvent.press(screen.getByLabelText('Abrir README.md'));
    expect((router.push as jest.Mock).mock.calls).toEqual([['/cerebro/archivo/contabilidad/mis%20facturas/2026.beancount'], ['/cerebro/archivo/README.md']]);
    expect(screen.queryByTestId('message-source-missing')).toBeNull();
  });

  it('says what the record does not hold, with no files', async () => {
    await render(<MessageView message={said([{ type: 'text', text: 'No lo tengo.' }, { type: 'sources', paths: [], missing: 'Cómo facturáis' }])} mine={false} showAuthor names={[]} />);
    expect(screen.getByText('No está en el registro: Cómo facturáis')).toBeTruthy();
    expect(screen.queryByText('Sale de')).toBeNull();
  });

  it('leaves out a malformed part, and a message without one has no sources', async () => {
    await render(<MessageView message={said([{ type: 'text', text: 'Hola.' }, { type: 'sources', paths: [3, ''] }])} mine={false} showAuthor names={[]} />);
    expect(screen.getByText('Hola.')).toBeTruthy();
    expect(screen.queryByTestId('message-sources')).toBeNull();
  });
});
