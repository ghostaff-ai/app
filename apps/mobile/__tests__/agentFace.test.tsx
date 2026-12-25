import type { ChatMessage } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { MessageView } from '@/components/chat/Message';
import { ChatAgentContext } from '@/lib/chatAgent';

let mockDesktop = false;
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn(), replace: jest.fn() } }));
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
  it.each([false, true])('opens its chat, from any other chat (on a desktop: %s)', async (desktop) => {
    mockDesktop = desktop;
    await render(<MessageView message={reply} mine={false} look={{ ghost: 'base', appearance: null }} showAuthor names={[]} />);
    await fireEvent.press(screen.getByLabelText('Abrir el chat de Secretaría'));
    expect(router.push).toHaveBeenCalledWith('/chat/agent-1');
  });

  it('is only a picture when the agent is unknown', async () => {
    await render(<MessageView message={{ ...reply, authorAgentId: null }} mine={false} showAuthor names={[]} />);
    expect(screen.getByText('Lo preparo esta tarde')).toBeTruthy();
    expect(screen.queryByTestId('message-agent-face')).toBeNull();
  });

  beforeEach(() => {
    mockDesktop = false;
    jest.mocked(router.push).mockClear();
    jest.mocked(router.replace).mockClear();
  });

  it('opens its sheet in its own chat, as the header does', async () => {
    await render(
      <ChatAgentContext.Provider value="agent-1">
        <MessageView message={reply} mine={false} look={{ ghost: 'base', appearance: null }} showAuthor names={[]} />
      </ChatAgentContext.Provider>,
    );
    await fireEvent.press(screen.getByLabelText('Ver la ficha de Secretaría'));
    expect(router.push).toHaveBeenCalledWith('/agente/agent-1/ajustes?thread=t1');
  });
});
