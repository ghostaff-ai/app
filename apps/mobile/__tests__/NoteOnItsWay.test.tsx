import { fireEvent, render, screen } from '@testing-library/react-native';
import { VoiceNote } from '@/components/chat/VoiceNote';
import type { QueuedNote } from '@/lib/sendQueue';

let mockNotes: Partial<QueuedNote>[] = [];
const mockRetry = jest.fn();
const mockDiscard = jest.fn();
jest.mock('@/lib/sendQueue', () => ({
  queuedNotes: () => mockNotes,
  subscribeToQueue: () => () => {},
  recordingOf: (id: string) => `file:///documents/send-queue/${id}.m4a`,
  retryNote: (id: string) => mockRetry(id),
  discardNote: async (id: string) => mockDiscard(id),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/chat/AudioClip', () => ({ AudioClip: () => null }));

const show = () =>
  render(
    <VoiceNote part={{ type: 'voice', path: 'sending:n1', mediaType: 'audio/mp4', durationMs: 4_000, transcription: 'pending' }} messageId="sending:n1" transcript={null} createdAt="2026-12-01T09:00:00Z" />,
  );

it('says nothing while its first try goes, not even that it could not be transcribed', async () => {
  mockNotes = [{ id: 'n1', state: 'waiting', problem: null }];
  await show();
  expect(screen.queryByLabelText('Descartar la nota')).toBeNull();
  expect(screen.queryByText('No se ha podido transcribir.')).toBeNull();
});

it('waiting to be tried again, says it will go by itself, not in red', async () => {
  mockNotes = [{ id: 'n1', state: 'waiting', problem: 'Se enviará sola.' }];
  await show();
  expect(screen.getByText('Se enviará sola.').props.className).not.toContain('text-no');
});

it('when it won’t go, says why in red, and it can be heard, tried again or discarded', async () => {
  mockNotes = [{ id: 'n1', state: 'failed', problem: 'La nota es demasiado larga.' }];
  await show();
  expect(screen.getByText('La nota es demasiado larga.').props.className).toContain('text-no');
  expect(screen.getByLabelText('Escuchar la nota')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Reintentar el envío'));
  expect(mockRetry).toHaveBeenCalledWith('n1');
  await fireEvent.press(screen.getByLabelText('Descartar la nota'));
  expect(mockDiscard).toHaveBeenCalledWith('n1');
});
