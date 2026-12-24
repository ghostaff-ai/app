import type { Decision } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DecisionDeck, DeckToast } from '@/components/DecisionDeck';

// An agent's action waiting for an OK, as a card of the deck (decision-model.md, PR 3).
const card: Decision = {
  id: 'a1',
  orgId: 'o',
  recordId: '',
  sourcePath: '',
  area: '',
  kind: 'accion',
  question: 'Publicar en Instagram',
  context: 'texto: Hola a todos',
  proposedBy: 'Redes',
  createdOn: '2026-11-25',
  ruleProposal: null,
  recommendation: 'Aprobar',
  ifYes: null,
  ifNo: null,
  quote: null,
  sources: [],
  dueOn: null,
  options: [],
  recommendedOption: null,
  highStakes: false,
  agent: { id: 'g1', name: 'Redes', ghost: 'redes' },
  answer: null,
  closedAt: null,
  action: { id: 'a1', threadId: 't1' },
};

jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' }, organizations: [] }) }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'http://engine' }) }));
jest.mock('@/lib/hooks/useCardOrigin', () => ({ useCardOrigin: () => ({ view: null, error: null, photo: null, runs: [] }) }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}));

describe('an action in the deck', () => {
  it('shows what it will do, open, with «No» and «Aprobar» floating over it', async () => {
    const onMove = jest.fn();
    await render(<DecisionDeck cards={[card]} onMove={onMove} top={0} onClose={jest.fn()} />);
    expect(screen.getByText('texto: Hola a todos')).toBeTruthy();
    expect(screen.getByText('Al aprobarlo se hace enseguida y no se puede deshacer.')).toBeTruthy();
    expect(screen.getByTestId('asker-line')).toHaveTextContent('Redes');
    expect(screen.getByTestId('choice-ok')).toHaveTextContent('Aprobar');
    fireEvent.press(screen.getByTestId('choice-no'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(card, 'no', undefined, {}), { timeout: 3000 });
  });

  it('cannot be undone once approved, only once left for later', async () => {
    await render(<DeckToast move={{ decision: card, kind: 'ok' }} onUndo={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByText('Aprobado: se está haciendo')).toBeTruthy();
    expect(screen.queryByTestId('deck-undo')).toBeNull();
    await render(<DeckToast move={{ decision: card, kind: 'later' }} onUndo={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByTestId('deck-undo')).toBeTruthy();
  });
});
