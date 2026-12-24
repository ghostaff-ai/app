import type { ChatMessage } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ShortAnswer } from '@/components/chat/ShortAnswer';
import { writingReply } from '@/lib/hooks/useChat';

// An agent's answer as General shows it (docs/plans/ongoing/general-chat.md, decision 8).

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('@/components/chat/working/WorkingFace', () => ({ WorkingFace: () => null }));

const short = (p: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 's1',
  threadId: 'general',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'fin',
  authorName: 'Finanzas',
  parts: [{ type: 'text', text: 'Archivada la 230.' }],
  state: 'done',
  steps: [],
  replyTo: 'm1',
  shortOf: 'passed',
  createdAt: '2026-12-22T10:00:00Z',
  ...p,
});

beforeEach(() => jest.mocked(router.push).mockClear());

describe('ShortAnswer', () => {
  it('a tap opens the whole answer in the agent’s chat', async () => {
    await render(<ShortAnswer message={short({ shortAnswer: 'full' })} canOpen />);
    await fireEvent.press(screen.getByTestId('short-answer'));
    expect(router.push).toHaveBeenCalledWith('/chat/fin?m=full');
  });

  it('while it works, a tap opens what was asked', async () => {
    await render(<ShortAnswer message={short({ state: 'working', parts: [] })} canOpen />);
    expect(screen.getByText(/Trabajando en ello/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('short-answer'));
    expect(router.push).toHaveBeenCalledWith('/chat/fin?m=passed');
  });

  it('says when it needs someone', async () => {
    await render(<ShortAnswer message={short({ ping: 'te_necesita' })} canOpen />);
    expect(screen.getByLabelText('Finanzas: Te necesita. Archivada la 230.')).toBeTruthy();
  });

  it('only reads, for someone who can’t see the agent', async () => {
    await render(<ShortAnswer message={short()} canOpen={false} />);
    await fireEvent.press(screen.getByTestId('short-answer'));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('is not a reply to stop from General', () => {
    expect(writingReply([short({ state: 'working' })])).toBeNull();
  });
});
