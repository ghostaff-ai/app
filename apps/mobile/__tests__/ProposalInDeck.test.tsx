import { proposalCardFromRow } from '@ghostaff/shared/services';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DecisionDeck, DeckToast } from '@/components/DecisionDeck';
import { ProposalView } from '@/components/photo/ProposalView';
import { canSwipe } from '@/lib/deck';

// A block an agent proposes for its photo, as a card of the deck and on its page (agent-photo.md, PR 3).
const proposal = {
  title: 'Alcance por semana',
  why: 'Para ver si los reels van a más.',
  block: { kind: 'series' as const, title: 'Alcance por semana', unit: null, shape: 'bars' as const, points: [['2026-11-10', 1200], ['2026-11-17', 1800]] as [string, number][] },
};
const card = proposalCardFromRow({ agent_id: 'g1', proposal, updated_at: '2026-11-28T09:00:00Z', agents: { name: 'Redes', ghost: 'redes' } }, 'o');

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

describe('a photo proposal in the deck', () => {
  it('draws the block it proposes and says why, open, in the deck', async () => {
    await render(<DecisionDeck cards={[card]} onMove={jest.fn()} top={0} onClose={jest.fn()} />);
    expect(screen.getByText('¿Quieres ver «Alcance por semana» entre los widgets de Redes?')).toBeTruthy();
    expect(screen.getByTestId('photo-series')).toBeTruthy();
    expect(screen.getByText('Para ver si los reels van a más.')).toBeTruthy();
  });

  it('is added with «Añadir» or turned down with «Ahora no», never by a swipe', async () => {
    const onMove = jest.fn();
    await render(<DecisionDeck cards={[card]} onMove={onMove} top={0} onClose={jest.fn()} />);
    expect(screen.getByTestId('choice-ok')).toHaveTextContent('Añadir');
    expect(screen.getByTestId('choice-no')).toHaveTextContent('Ahora no');
    fireEvent.press(screen.getByTestId('choice-no'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(card, 'no', undefined, {}), { timeout: 3000 });
    expect(canSwipe(card)).toBe(false);
  });

  it('cannot be undone once answered', async () => {
    await render(<DeckToast move={{ decision: card, kind: 'no' }} onUndo={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByText('Descartado: no lo volverá a proponer')).toBeTruthy();
    expect(screen.queryByTestId('deck-undo')).toBeNull();
  });
});

describe('a photo proposal on the agent’s page', () => {
  it('offers «Ahora no» and «Añadir» only to whoever may talk to the agent', async () => {
    const onAnswer = jest.fn();
    const view = await render(<ProposalView proposal={proposal} agentName="Redes" canAnswer busy={false} error={null} onAnswer={onAnswer} />);
    expect(screen.getByText('Redes propone añadir')).toBeTruthy();
    fireEvent.press(screen.getByTestId('proposal-add'));
    expect(onAnswer).toHaveBeenCalledWith('add');
    await view.rerender(<ProposalView proposal={proposal} agentName="Redes" canAnswer={false} busy={false} error={null} onAnswer={onAnswer} />);
    expect(screen.queryByTestId('proposal-add')).toBeNull();
  });
});
