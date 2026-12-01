import type { ChatMessage } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { MessageView } from '@/components/chat/Message';

// Dirección's one-tap answers under its question (direccion-goes-after-you.md).
jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({}) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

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

describe('quick answers under Dirección’s question', () => {
  it('a tap sends that answer', async () => {
    const onQuickReply = jest.fn();
    await render(<MessageView message={asked} mine={false} showAuthor names={[]} onQuickReply={onQuickReply} />);
    fireEvent.press(screen.getByLabelText('Contestar «Outlook»'));
    expect(onQuickReply).toHaveBeenCalledWith('Outlook');
    expect(screen.getByText('Gmail')).toBeTruthy();
    expect(screen.getByText('WhatsApp')).toBeTruthy();
  });

  it('show only where the chat lets them answer: its newest message, once written', async () => {
    const { rerender } = await render(<MessageView message={asked} mine={false} showAuthor names={[]} />);
    expect(screen.queryByTestId('quick-replies')).toBeNull();
    await rerender(<MessageView message={{ ...asked, state: 'working' }} mine={false} showAuthor names={[]} onQuickReply={jest.fn()} />);
    expect(screen.queryByTestId('quick-replies')).toBeNull();
  });

  it('a malformed part shows nothing', async () => {
    const odd = { ...asked, parts: [{ type: 'text', text: '¿Y tú?' }, { type: 'quick_replies', options: 'Gmail' }] } as ChatMessage;
    await render(<MessageView message={odd} mine={false} showAuthor names={[]} onQuickReply={jest.fn()} />);
    expect(screen.queryByTestId('quick-replies')).toBeNull();
  });
});
