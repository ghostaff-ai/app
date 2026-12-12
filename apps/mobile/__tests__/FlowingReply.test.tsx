import { act, render, screen } from '@testing-library/react-native';
import { FlowingReply } from '@/components/chat/working/FlowingReply';

// An agent's reply as it writes it (agent-working-look.md, decision 3).

describe('FlowingReply', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('never shows a bold that is still open as its stars', async () => {
    await render(<FlowingReply text="Le debemos **1.240" names={[]} working still={false} />);
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.getByText('1.240')).toBeTruthy();
    expect(screen.queryByText(/\*\*/)).toBeNull();
  });

  it('keeps its caret away from screen readers', async () => {
    await render(<FlowingReply text="Hola" names={[]} working still={false} />);
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(screen.getByTestId('flowing-caret', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('flowing-caret')).toBeNull();
  });
});
