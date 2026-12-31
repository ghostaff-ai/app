import type { Decision } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { FocusCard } from '@/components/decision/FocusCard';

// The card with the phone's real floating footer (lib/keyboard.native), which the deck's tests put a stand-in for:
// what the page measures must not draw the card again and again.
let mockDrawn = 0;
jest.mock('@/components/decision/CardBody', () => {
  const { Text } = require('react-native');
  return {
    CardBody: ({ room }: { room: { height: number; footer: number } | null }) => {
      // Without end, it would take the whole memory before the test could fail.
      if (++mockDrawn > 30) throw new Error('The card is drawn again and again');
      return <Text testID="room">{room ? `${room.height}/${room.footer}` : 'none'}</Text>;
    },
  };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' }, organizations: [{ id: 'o', role: 'owner' }] }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'http://engine' }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const card: Decision = {
  id: 'a',
  orgId: 'o',
  recordId: 'a',
  sourcePath: 'por-decidir/a.yaml',
  area: 'finanzas',
  kind: 'precio',
  question: '¿Subimos el precio?',
  context: 'Por qué',
  proposedBy: 'finanzas',
  createdOn: '2026-11-20',
  ruleProposal: null,
  recommendation: 'Subir',
  ifYes: 'Más margen.',
  ifNo: 'Seguimos igual.',
  quote: null,
  sources: [],
  dueOn: null,
  options: [],
  recommendedOption: null,
  highStakes: false,
  agent: null,
  answer: null,
  closedAt: null,
};
const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });

it('settles once the page is measured, instead of drawing the card without end', async () => {
  await render(<FocusCard card={card} top={0} onClose={jest.fn()} onAnswer={jest.fn(async () => {})} />);
  await fireEvent(screen.getByTestId('focus-scroll'), 'layout', layout(700));
  await fireEvent(screen.getByTestId('focus-footer'), 'layout', layout(280));
  expect(screen.getByTestId('room')).toHaveTextContent('700/280');
  const before = mockDrawn;
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(mockDrawn).toBe(before);
});
