import { render, screen } from '@testing-library/react-native';
import Conversacion from '@/app/(app)/conversacion/[id]';

// A link to a thread opens that agent's chat; from a card's «Ver en el chat», at its message (card-screen.md, PR 4).
let mockParams: { id: string; m?: string } = { id: 't1' };
let mockRoute: string | null | undefined = '/chat/g1';
jest.mock('expo-router', () => {
  const { Text } = require('react-native');
  return { useLocalSearchParams: () => mockParams, Redirect: ({ href }: { href: string }) => <Text testID="redirect">{href}</Text> };
});
jest.mock('@/lib/hooks/useChat', () => ({ useThreadRoute: () => mockRoute }));

describe('a link to a conversation', () => {
  it('opens the agent’s chat', async () => {
    mockParams = { id: 't1' };
    await render(<Conversacion />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/chat/g1');
  });

  it('opens it at the message a card started in', async () => {
    mockParams = { id: 't1', m: 'm 2' };
    await render(<Conversacion />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/chat/g1?m=m%202');
  });

  it('leaves General as it is', async () => {
    mockParams = { id: 't1', m: 'm2' };
    mockRoute = '/general';
    await render(<Conversacion />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/general');
  });
});
