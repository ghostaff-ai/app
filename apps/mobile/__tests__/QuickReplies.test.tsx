import type { ChatMessage } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { MessageView } from '@/components/chat/Message';
import type { QuickPicks } from '@/lib/hooks/useQuickPicks';

// Dirección's quick answers under its question (direccion-goes-after-you.md).
jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({}) }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));

const asked: ChatMessage = {
  id: 'm2',
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  authorName: 'Dirección',
  parts: [
    { type: 'text', text: '¿Dónde te llega todo cada día?' },
    { type: 'quick_replies', options: ['Gmail', 'Outlook', 'WhatsApp'] },
  ],
  state: 'done',
  steps: [],
  createdAt: new Date().toISOString(),
};
const several: ChatMessage = { ...asked, parts: [asked.parts[0]!, { type: 'quick_replies', options: ['Gmail', 'Outlook', 'WhatsApp'], multiple: true }] };

const controls = (picked: string[] = [], busy = false): QuickPicks => ({ picked, busy, pick: jest.fn(), toggle: jest.fn(), sendPicked: jest.fn() });

describe('quick answers under Dirección’s question', () => {
  it('a tap sends that answer, and the line below says they can write or record instead', async () => {
    const c = controls();
    await render(<MessageView message={asked} mine={false} showAuthor names={[]} quickPicks={c} />);
    await fireEvent.press(screen.getByLabelText('Contestar «Outlook»'));
    expect(c.pick).toHaveBeenCalledWith('Outlook');
    expect(c.toggle).not.toHaveBeenCalled();
    expect(screen.getByText('Gmail')).toBeTruthy();
    expect(screen.getByText('O contesta escribiendo o con un audio.')).toBeTruthy();
    expect(screen.queryByText('Enviar')).toBeNull();
  });

  it('a question of several marks each tap, and «Enviar» shows once one is marked', async () => {
    const c = controls();
    const { rerender } = await render(<MessageView message={several} mine={false} showAuthor names={[]} quickPicks={c} />);
    await fireEvent.press(screen.getByLabelText('Outlook'));
    expect(c.toggle).toHaveBeenCalledWith('Outlook');
    expect(c.pick).not.toHaveBeenCalled();
    expect(screen.queryByText('Enviar')).toBeNull();
    expect(screen.getByText('Marca las que sean. Puedes añadir algo escribiendo o con un audio.')).toBeTruthy();

    const marked = controls(['Gmail', 'Outlook']);
    await rerender(<MessageView message={several} mine={false} showAuthor names={[]} quickPicks={marked} />);
    expect(screen.getByLabelText('Gmail').props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    expect(screen.getByLabelText('WhatsApp').props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(screen.getByLabelText('Enviar las 2 respuestas marcadas'));
    expect(marked.sendPicked).toHaveBeenCalled();
  });

  it('while an answer goes, its taps wait', async () => {
    await render(<MessageView message={several} mine={false} showAuthor names={[]} quickPicks={controls(['Gmail'], true)} />);
    expect(screen.getByLabelText('Outlook').props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    expect(screen.getByLabelText('Enviar la respuesta marcada').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  });

  it('show only where the chat lets them answer: its newest message, once written', async () => {
    const { rerender } = await render(<MessageView message={asked} mine={false} showAuthor names={[]} />);
    expect(screen.queryByTestId('quick-replies')).toBeNull();
    await rerender(<MessageView message={{ ...asked, state: 'working' }} mine={false} showAuthor names={[]} quickPicks={controls()} />);
    expect(screen.queryByTestId('quick-replies')).toBeNull();
  });

  it('a malformed part shows nothing', async () => {
    const odd = { ...asked, parts: [{ type: 'text', text: '¿Y tú?' }, { type: 'quick_replies', options: 'Gmail' }] } as ChatMessage;
    await render(<MessageView message={odd} mine={false} showAuthor names={[]} quickPicks={controls()} />);
    expect(screen.queryByTestId('quick-replies')).toBeNull();
  });
});
