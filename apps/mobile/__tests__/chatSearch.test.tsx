import type { ChatMessage } from '@ghostaff/shared';
import type { SearchFrom } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ChatSearch } from '@/components/chat/ChatSearch';
import { findMessages } from '@/lib/hooks/useChatSearch';

// A chat's search looks through all of it (chat-like-whatsapp.md, phase 4): the messages loaded at once, the ones
// before them in the database.

type Page = { found: ChatMessage[]; next: SearchFrom | null };
/** The searches asked of the database, each answered by hand. */
let mockAsked: { query: string; from: SearchFrom | null; answer: (p: Page) => void; fail: () => void }[] = [];
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({
  searchMessages: (_c: unknown, _t: string, query: string, from: SearchFrom | null) =>
    new Promise((answer, reject) => mockAsked.push({ query, from, answer: answer as never, fail: () => reject(new Error('sin conexión')) })),
}));

const say = (n: number, text: string, over: Partial<ChatMessage> = {}, voice = false): ChatMessage => ({
  id: `m${n}`, threadId: 't', authorKind: 'person', authorUserId: 'a', authorAgentId: null, authorName: 'Álvaro',
  parts: [...(voice ? [{ type: 'voice' as const, path: 'p', mediaType: 'audio/mp4', durationMs: 1, transcription: 'done' as const }] : []), { type: 'text', text }],
  state: 'done', steps: [], createdAt: new Date(Date.UTC(2026, 10, 26, 10, n)).toISOString(), ...over,
});
const loaded = [say(10, 'La feria de Valencia'), say(11, 'Otra cosa'), say(12, 'Otra FERIA')];
const asking = /Buscando en todo el chat/;

let mockPick: jest.Mock;
const open = async (messages = loaded) => {
  await render(<ChatSearch threadId="t" messages={messages} onPick={mockPick} onClose={() => {}} />);
};
const type = async (query: string, wait = 300) => {
  await fireEvent.changeText(screen.getByLabelText('Buscar en el chat'), query);
  await act(async () => void jest.advanceTimersByTime(wait));
};
const answer = (i: number, found: ChatMessage[], next: SearchFrom | null = null) => act(async () => mockAsked[i]!.answer({ found, next }));
const found = () => screen.queryAllByText(/feria|señal/i).filter((t) => !/Nada con/.test(String(t.props.children))).map((t) => [t.props.children].flat(2).join(''));

beforeEach(() => {
  jest.useFakeTimers();
  mockAsked = [];
  mockPick = jest.fn(async () => true);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('finds every word, accents and case aside, a voice note by what was said, newest first, never a deleted one', () => {
  const ms = [say(1, 'La feria de Valencia'), say(2, 'Pagamos la señal', {}, true), say(3, 'Otra FERIA'), say(4, 'feria', { deletedAt: '2026-11-27T10:00:00Z' })];
  expect(findMessages(ms, 'feria').map((m) => m.id)).toEqual(['m3', 'm1']);
  expect(findMessages(ms, 'senal pagamos').map((m) => m.id)).toEqual(['m2']);
  expect(findMessages(ms, '  ')).toEqual([]);
});

it('shows what is loaded at once, then what the database finds before it', async () => {
  await open();
  await type('féria', 0);
  expect(found()).toEqual(['Otra FERIA', 'La feria de Valencia']);
  expect(screen.getByText(asking)).toBeOnTheScreen();
  await act(async () => void jest.advanceTimersByTime(300));
  expect(mockAsked).toHaveLength(1);
  expect(mockAsked[0]).toMatchObject({ query: 'feria', from: { createdAt: loaded[0]!.createdAt, id: null } });
  // The oldest loaded comes again: once in the list.
  await answer(0, [loaded[0]!, say(2, 'Una feria antigua')]);
  expect(found()).toEqual(['Otra FERIA', 'La feria de Valencia', 'Una feria antigua']);
  expect(screen.queryByText(asking)).toBeNull();
});

it('says there is nothing only once the database has said so', async () => {
  await open();
  await type('señal');
  expect(screen.queryByText(/Nada con/)).toBeNull();
  await answer(0, []);
  expect(screen.getByText(/Nada con/)).toBeOnTheScreen();
});

it('asks once the person stops typing, and leaves out an answer to an earlier search', async () => {
  await open([]);
  await type('f', 100);
  await type('fe', 100);
  await type('feria');
  await type('feria señal');
  expect(mockAsked.map((a) => a.query)).toEqual(['feria', 'feria senal']);
  await answer(1, [say(3, 'La señal de la feria')]);
  await answer(0, [say(2, 'Una feria antigua')]);
  expect(found()).toEqual(['La señal de la feria']);
});

it('brings the next page at the end of the list, after what it has', async () => {
  await open([]);
  await type('feria');
  const next = { createdAt: '2026-11-26T10:03:00Z', id: 'm3' };
  await answer(0, [say(4, 'feria cuatro'), say(3, 'feria tres')], next);
  await act(async () => screen.getByTestId('chat-search-found').props.onEndReached?.());
  expect(mockAsked[1]).toMatchObject({ query: 'feria', from: next });
  await answer(1, [say(2, 'feria dos')]);
  expect(found()).toEqual(['feria cuatro', 'feria tres', 'feria dos']);
  expect(screen.getByTestId('chat-search-found').props.onEndReached).toBeUndefined();
});

it('keeps what it found when the database fails, says so, and asks again', async () => {
  await open();
  await type('feria');
  await act(async () => mockAsked[0]!.fail());
  expect(screen.getByText('No hemos podido buscar en todo el chat.')).toBeOnTheScreen();
  expect(found()).toHaveLength(2);
  await fireEvent.press(screen.getByText('Reintentar'));
  expect(mockAsked[1]).toMatchObject({ query: 'feria', from: { id: null } });
  await answer(1, [say(2, 'Una feria antigua')]);
  expect(found()).toHaveLength(3);
  expect(screen.queryByText('Reintentar')).toBeNull();
});

it.each([
  ['the message is gone', async () => false, 'Ese mensaje ya no está en el chat.'],
  ['it cannot be read', async () => Promise.reject(new Error('sin conexión')), 'No hemos podido ir a ese mensaje. Prueba de nuevo.'],
])('stays, and says why, when %s', async (_when, result, line) => {
  mockPick = jest.fn(result);
  await open();
  await type('valencia');
  await fireEvent.press(screen.getByText('La feria de Valencia'));
  expect(mockPick).toHaveBeenCalledWith('m10');
  expect(screen.getByText(line)).toBeOnTheScreen();
});
