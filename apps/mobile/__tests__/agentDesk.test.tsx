import { render, screen } from '@testing-library/react-native';
import Agente from '@/app/(app)/agente/[id]';

// An agent's widgets are the other side of its chat: their old address, in links and older pushes, opens them there.

jest.mock('expo-router', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { Redirect: ({ href }: { href: string }) => <T testID="redirect">{href}</T>, useLocalSearchParams: () => ({ id: 'a1' }) };
});

it('opens the agent’s widgets in its chat', async () => {
  await render(<Agente />);
  expect(screen.getByTestId('redirect')).toHaveTextContent('/chat/a1?ver=widgets');
});
