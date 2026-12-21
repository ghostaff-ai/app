import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';
import { useCardMic } from '@/components/card/CardMic';
import type { RecordedNote } from '@/lib/hooks/useVoiceNote';

// A card's note, spoken: what is said comes back as text into the box (docs/plans/ongoing/card-media.md).

const mockDictate = jest.fn(async (..._a: unknown[]) => 'Este mejor el lunes');
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ dictateNote: (...a: unknown[]) => mockDictate(...a) }));
const mockEngine = { url: 'http://engine' };
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));
let mockSend: ((n: RecordedNote) => Promise<void>) | null = null;
const mockVoice = { start: jest.fn(async () => {}), finish: jest.fn(async () => {}), cancel: jest.fn(async () => {}) };
jest.mock('@/lib/hooks/useVoiceNote', () => ({
  useVoiceNote: ({ send }: { send: (n: RecordedNote) => Promise<void> }) => {
    mockSend = send;
    return { ...mockVoice, state: 'idle', seconds: 0, live: [], error: null, held: false, heldUri: null, pause: jest.fn(), resume: jest.fn(), resend: jest.fn(), discard: jest.fn(), clearError: jest.fn() };
  },
}));

function Card() {
  const [note, setNote] = useState('Ojo:');
  const { mic, bar, live } = useCardMic({ orgId: 'o1', label: 'Hablar a Orgánico', onText: (t) => setNote((n) => `${n} ${t}`) });
  return (
    <>
      {bar}
      {live ? null : <Text testID="box">caja</Text>}
      {live ? null : mic}
      <Text testID="note">{note}</Text>
    </>
  );
}

beforeEach(() => jest.clearAllMocks());

it('a tap records, and what was said goes into the note', async () => {
  await render(<Card />);
  await act(async () => fireEvent.press(screen.getByLabelText('Hablar a Orgánico')));
  expect(mockVoice.start).toHaveBeenCalledTimes(1);
  await act(async () => fireEvent.press(screen.getByTestId('card-mic-done')));
  expect(mockVoice.finish).toHaveBeenCalledTimes(1);
  const audio = new Blob(['x'], { type: 'audio/mp4' });
  await act(async () => mockSend!({ audio, mimeType: 'audio/mp4', durationMs: 2000, waveform: [] }));
  expect(mockDictate).toHaveBeenCalledWith(mockEngine, 'o1', audio, 'audio/mp4');
  expect(screen.getByTestId('note')).toHaveTextContent('Ojo: Este mejor el lunes');
});

it('throws the recording away with «Borrar», and nothing is passed to text', async () => {
  await render(<Card />);
  await act(async () => fireEvent.press(screen.getByTestId('card-mic')));
  await act(async () => fireEvent.press(screen.getByLabelText('Borrar')));
  expect(mockVoice.cancel).toHaveBeenCalledTimes(1);
  expect(mockVoice.finish).not.toHaveBeenCalled();
  expect(screen.queryByTestId('card-mic-recording')).toBeNull();
  expect(screen.getByTestId('note')).toHaveTextContent('Ojo:');
});

it('says so when nothing was heard, and leaves the note as it was', async () => {
  mockDictate.mockResolvedValueOnce('');
  await render(<Card />);
  await act(async () => mockSend!({ audio: new Blob(['x']), mimeType: 'audio/mp4', durationMs: 2000, waveform: [] }));
  expect(screen.getByText('No se ha oído nada. Prueba otra vez.')).toBeTruthy();
  expect(screen.getByTestId('note')).toHaveTextContent('Ojo:');
});

it('takes the box\'s place while it records, and gives it back when done', async () => {
  await render(<Card />);
  expect(screen.getByTestId('box')).toBeTruthy();
  await act(async () => fireEvent.press(screen.getByTestId('card-mic')));
  expect(screen.getByTestId('card-mic-recording')).toBeTruthy();
  expect(screen.queryByTestId('box')).toBeNull();
  await act(async () => fireEvent.press(screen.getByTestId('card-mic-done')));
  expect(screen.queryByTestId('card-mic-recording')).toBeNull();
  expect(screen.getByTestId('box')).toBeTruthy();
});
