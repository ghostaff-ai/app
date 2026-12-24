import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ProposalQuote } from '@/components/chat/DecisionInChat';

// A question about a photo proposal shows it above the words (card-screen.md, PR 2), as a decision's does.
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));

describe('ProposalQuote', () => {
  it('says what it is about and opens the proposal', async () => {
    await render(<ProposalQuote part={{ type: 'proposal_quote', agentId: 'g2', title: 'Proveedores de la pulsera' }} />);
    expect(screen.getByText('Sobre su propuesta para la foto')).toBeTruthy();
    await fireEvent.press(screen.getByText('Proveedores de la pulsera'));
    expect(router.push).toHaveBeenCalledWith('/decision/foto/g2');
  });
});
