import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { OnItsWay } from '@/components/chat/OnItsWay';
import { VoiceNote } from '@/components/chat/VoiceNote';
import type { ChatMessage } from '@ghostaff/shared';
import { MessageView } from '@/components/chat/Message';
import type { QueuedItem } from '@/lib/sendQueue';

let mockNotes: Partial<QueuedItem>[] = [];
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@/lib/haptics', () => ({ tap: jest.fn() }));
const mockRetry = jest.fn();
const mockDiscard = jest.fn();
jest.mock('@/lib/sendQueue', () => ({
  queuedItems: () => mockNotes,
  subscribeToQueue: () => () => {},
  localUriOf: (n: { id: string }) => `file:///documents/send-queue/${n.id}.m4a`,
  retryItem: (id: string) => mockRetry(id),
  discardItem: async (id: string) => mockDiscard(id),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/chat/AudioClip', () => ({ AudioClip: () => null }));

const show = () =>
  render(
    <VoiceNote part={{ type: 'voice', path: 'sending:n1', mediaType: 'audio/mp4', durationMs: 4_000, transcription: 'pending' }} messageId="sending:n1" transcript={null} createdAt="2026-12-01T09:00:00Z" />,
  );

it('says nothing while its first try goes, not even that it could not be transcribed', async () => {
  mockNotes = [{ id: 'n1', kind: 'voice', state: 'waiting', problem: null }];
  await show();
  expect(screen.queryByLabelText('Descartar la nota')).toBeNull();
  expect(screen.queryByText('No se ha podido transcribir.')).toBeNull();
});

it('waiting to be tried again, says it will go by itself, not in red', async () => {
  mockNotes = [{ id: 'n1', kind: 'voice', state: 'waiting', problem: 'Se enviará sola.' }];
  await show();
  expect(screen.getByText('Se enviará sola.').props.className).not.toContain('text-no');
});

it('when it won’t go, says why in red, and it can be heard, tried again or discarded', async () => {
  mockNotes = [{ id: 'n1', kind: 'voice', state: 'failed', problem: 'La nota es demasiado larga.' }];
  await show();
  expect(screen.getByText('La nota es demasiado larga.').props.className).toContain('text-no');
  expect(screen.getByLabelText('Escuchar la nota')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Reintentar el envío'));
  expect(mockRetry).toHaveBeenCalledWith('n1');
  await fireEvent.press(screen.getByLabelText('Descartar la nota'));
  expect(mockDiscard).toHaveBeenCalledWith('n1');
});

describe('words, photos and files', () => {
  it('that won’t go keep their text: it can be copied before discarding them', async () => {
    mockNotes = [{ id: 'n1', kind: 'words', body: 'Hola a todos', state: 'failed', problem: 'No puedes escribir en esta conversación.' }];
    await render(<OnItsWay messageId="sending:n1" />);
    expect(screen.queryByLabelText('Escuchar la nota')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Copiar el texto'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Hola a todos');
    await fireEvent.press(screen.getByLabelText('Reintentar el envío'));
    expect(mockRetry).toHaveBeenLastCalledWith('n1');
    await fireEvent.press(screen.getByLabelText('Descartar el mensaje'));
    expect(mockDiscard).toHaveBeenLastCalledWith('n1');
  });

  it('are named for what they are, and a photo without words has none to copy', async () => {
    mockNotes = [
      { id: 'n1', kind: 'file', mediaType: 'image/jpeg', name: 'a.jpg', state: 'waiting', problem: 'x' },
      { id: 'n2', kind: 'file', mediaType: 'application/pdf', name: 'a.pdf', caption: 'mira', state: 'waiting', problem: 'x' },
    ];
    await render(
      <>
        <OnItsWay messageId="sending:n1" />
        <OnItsWay messageId="sending:n2" />
      </>,
    );
    expect(screen.getByLabelText('Descartar la foto')).toBeTruthy();
    expect(screen.getByLabelText('Descartar el archivo')).toBeTruthy();
    expect(screen.getAllByLabelText('Copiar el texto')).toHaveLength(1);
  });

  it('that couldn’t be written down say so: closing the app loses them', async () => {
    mockNotes = [{ id: 'n1', kind: 'words', body: 'Hola', state: 'waiting', problem: 'Se enviará solo.', volatile: true }];
    await render(<OnItsWay messageId="sending:n1" />);
    expect(screen.getByText(/No cierres la app/)).toBeTruthy();
  });

  it('show it inside their bubble in the chat, and nothing once stored', async () => {
    mockNotes = [{ id: 'n1', kind: 'words', body: '👍', state: 'failed', problem: 'No puedes escribir en esta conversación.' }];
    const message = (id: string): ChatMessage => ({ id, threadId: 't', authorKind: 'person', authorUserId: 'me', authorAgentId: null, authorName: '', parts: [{ type: 'text', text: '👍' }], state: 'done', steps: [], createdAt: '2026-12-01T09:00:00Z' });
    const view = await render(<MessageView message={message('sending:n1')} mine showAuthor names={[]} />);
    expect(screen.getByTestId('on-its-way')).toBeTruthy();
    expect(screen.queryByTestId('emoji-message')).toBeNull();
    await view.rerender(<MessageView message={message('n1')} mine showAuthor names={[]} />);
    expect(screen.queryByTestId('on-its-way')).toBeNull();
    expect(screen.getByTestId('emoji-message')).toBeTruthy();
  });
});
