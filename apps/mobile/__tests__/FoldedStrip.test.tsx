import { fireEvent, render, screen } from '@testing-library/react-native';
import { FoldedStrip } from '@/components/desktop/FoldedStrip';
import { ChatsCircle, UsersThree } from '@/components/icons';

// A folded column on a desktop (docs/plans/ongoing/resizable-panes.md,
// decision 3): a strip with its name that opens it again.

describe('FoldedStrip', () => {
  it('shows the folded chat and opens it again', async () => {
    const onOpen = jest.fn();
    await render(<FoldedStrip label="Chat" icon={ChatsCircle} onOpen={onOpen} />);
    expect(screen.getByText('Chat')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir el chat' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('names the desk as the desk', async () => {
    await render(<FoldedStrip label="Mesa" icon={UsersThree} onOpen={() => {}} />);
    expect(screen.getByRole('button', { name: 'Abrir la mesa' })).toBeTruthy();
  });
});
