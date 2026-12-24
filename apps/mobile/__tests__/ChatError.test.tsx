import { TEXTS } from '@ghostaff/shared';
import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ChatError } from '@/components/chat/ChatError';
import { CAMERA_DENIED } from '@/lib/hooks/useMessageActions';

let mockTrouble: 'offline' | 'down' | null = null;
jest.mock('@/lib/connection', () => ({ ...jest.requireActual('@/lib/connection'), useTrouble: () => mockTrouble }));
afterEach(() => (mockTrouble = null));

describe('ChatError', () => {
  it('leaves it to the line on top to say there is no connection, and says it when that line is not there', async () => {
    const { rerender } = await render(<ChatError texts={[TEXTS.network]} />);
    expect(screen.getByText(TEXTS.network)).toBeTruthy();
    mockTrouble = 'offline';
    await rerender(<ChatError texts={[TEXTS.network, null]} />);
    expect(screen.toJSON()).toBeNull();
    await rerender(<ChatError texts={[TEXTS.timeout]} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('still says anything else while there is no connection', async () => {
    mockTrouble = 'offline';
    await render(<ChatError texts={[TEXTS.network, '«a.pdf» pasa de 25 MB.']} />);
    expect(screen.getByText('«a.pdf» pasa de 25 MB.')).toBeTruthy();
  });

  it('shows nothing without an error', async () => {
    await render(<ChatError texts={[null]} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('offers the settings when the camera was refused', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await render(<ChatError texts={[CAMERA_DENIED]} />);
    await fireEvent.press(screen.getByLabelText('Abrir ajustes'));
    expect(openSettings).toHaveBeenCalled();
  });

  it('offers nothing more for any other error', async () => {
    await render(<ChatError texts={['No se ha podido.']} />);
    expect(screen.getByText('No se ha podido.')).toBeTruthy();
    expect(screen.queryByLabelText('Abrir ajustes')).toBeNull();
  });
});
