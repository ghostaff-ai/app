import type { ChatMessage } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { MessageView } from '@/components/chat/Message';
import { ChatAgentContext } from '@/lib/chatAgent';

let mockDesktop = false;
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => mockDesktop }));
jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({}) }));

const reply: ChatMessage = {
  id: 'm1',
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'agent-1',
  authorName: 'Secretaría',
  parts: [{ type: 'text', text: 'Lo preparo esta tarde' }],
  state: 'done',
  steps: [],
  createdAt: new Date().toISOString(),
};

describe("an agent's ghost beside its message", () => {
  it('opens its page', async () => {
    await render(<MessageView message={reply} mine={false} ghost="base" showAuthor names={[]} />);
    expect(screen.getByText('Lo preparo esta tarde')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Ver la mesa de Secretaría'));
    expect(router.push).toHaveBeenCalledWith('/agente/agent-1');
  });

  it('is only a picture when the agent is unknown', async () => {
    await render(<MessageView message={{ ...reply, authorAgentId: null }} mine={false} showAuthor names={[]} />);
    expect(screen.getByText('Lo preparo esta tarde')).toBeTruthy();
    expect(screen.queryByLabelText('Ver la mesa de Secretaría')).toBeNull();
  });

  beforeEach(() => {
    mockDesktop = false;
    jest.mocked(router.push).mockClear();
    jest.mocked(router.replace).mockClear();
  });

  it('takes its own chat’s place on a phone, as «Su mesa» does, so chats don’t pile up', async () => {
    await render(
      <ChatAgentContext.Provider value="agent-1">
        <MessageView message={reply} mine={false} ghost="base" showAuthor names={[]} />
      </ChatAgentContext.Provider>,
    );
    fireEvent.press(screen.getByLabelText('Ver la mesa de Secretaría'));
    expect(router.replace).toHaveBeenCalledWith('/agente/agent-1');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('opens the agent’s chat, its desk beside, on a desktop; and in that chat it is only a picture', async () => {
    mockDesktop = true;
    await render(<MessageView message={reply} mine={false} ghost="base" showAuthor names={[]} />);
    fireEvent.press(screen.getByLabelText('Ver la mesa de Secretaría'));
    expect(router.push).toHaveBeenCalledWith('/chat/agent-1');
    await render(
      <ChatAgentContext.Provider value="agent-1">
        <MessageView message={reply} mine={false} ghost="base" showAuthor names={[]} />
      </ChatAgentContext.Provider>,
    );
    expect(screen.queryByLabelText('Ver la mesa de Secretaría')).toBeNull();
  });
});
