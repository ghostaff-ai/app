import { proposalCardFromRow } from '@ghostaff/shared/services';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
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

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success' },
}));

describe('a photo proposal in the deck', () => {
  it('draws the block it proposes, says why, and opens its own screen on a tap', async () => {
    await render(<DecisionDeck cards={[card]} onMove={jest.fn()} />);
    expect(screen.getByText('¿Quieres ver «Alcance por semana» en la ficha de Redes?')).toBeTruthy();
    expect(screen.getByTestId('photo-series')).toBeTruthy();
    expect(screen.getByText('Para ver si los reels van a más.')).toBeTruthy();
    expect(screen.getByTestId('deck-details')).toHaveTextContent('Ver detalles · Preguntar');
    fireEvent.press(screen.getByTestId('deck-card'));
    expect(router.push).toHaveBeenCalledWith('/decision/foto/g1');
  });

  it('is added with «Añadir» or turned down with «Ahora no», never by a swipe', async () => {
    const onMove = jest.fn();
    await render(<DecisionDeck cards={[card]} onMove={onMove} />);
    expect(screen.getByTestId('deck-ok')).toHaveTextContent('Añadir');
    expect(screen.getByTestId('deck-no')).toHaveTextContent('Ahora no');
    fireEvent.press(screen.getByTestId('deck-no'));
    expect(onMove).toHaveBeenCalledWith(card, 'no', undefined);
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
