import { render, screen } from '@testing-library/react-native';
import Agente from '@/app/(app)/agente/[id]';

// An agent's desk (sede-and-trays.md, decision 2): on a phone its own screen,
// opened from its sheet; on a desktop it stands beside the chat, so its address opens the chat.

let mockDesktop = false;
const agent = { id: 'a1', orgId: 'o1', name: 'Producto', ghost: 'base', department: 'producto', runner: 'chat', isMain: false };

jest.mock('expo-router', () => {
  const { Text: T } = jest.requireActual('react-native');
  return {
    router: { push: jest.fn(), replace: jest.fn() },
    Redirect: ({ href }: { href: string }) => <T testID="redirect">{href}</T>,
    Stack: { Screen: () => null },
    useFocusEffect: jest.fn(),
    useLocalSearchParams: () => ({ id: 'a1' }),
  };
});
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => mockDesktop }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: 'owner' } }) }));
jest.mock('@/lib/hooks/useChat', () => ({ useMyLevels: () => ({ levels: { a1: 'talk' }, reload: jest.fn() }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/agent/AgentPage', () => ({
  AgentPage: () => {
    const { Text: T } = jest.requireActual('react-native');
    return <T>su mesa</T>;
  },
}));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ getAgent: jest.fn(async () => agent) }));

beforeEach(() => {
  mockDesktop = false;
});

describe('an agent’s desk', () => {
  it('on a phone is its own screen, with no switch to the chat', async () => {
    await render(<Agente />);
    expect(await screen.findByText('su mesa')).toBeOnTheScreen();
    expect(screen.queryByText('Chat')).toBeNull();
  });

  it('on a desktop opens the chat, which has the desk beside it', async () => {
    mockDesktop = true;
    await render(<Agente />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/chat/a1');
  });
});

