// Bringing a Telegram chat into General (chat-import.md): the texts land first, and no voice note is brought before
// the person has seen how long they last and what they cost, and said yes.
import { EngineError } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import ImportChat from '@/app/(app)/importar-chat';

let mockRole = 'owner';
const mockPick = jest.fn();
/** What General holds from the chat, as the database would say. */
const mockIn = new Map<string, { author: string | null; transcription: string | null }>();
const mockTexts = jest.fn(async (_c: unknown, _o: string, batch: Array<{ key: string; author: string | null }>) => {
  for (const t of batch) mockIn.set(t.key, { author: t.author, transcription: mockIn.get(t.key)?.transcription ?? null });
  return batch.length;
});
const mockVoice = jest.fn(async (_e: unknown, _o: string, v: { key: string; author: string | null }, _audio: Blob) => {
  mockIn.set(v.key, { author: v.author, transcription: 'done' });
});

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { dismissTo: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/pickExport', () => ({ pickExport: (...a: unknown[]) => mockPick(...a) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole, name: 'Panadería' } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));
const mockEngine = { url: 'https://engine', token: async () => 't' };
jest.mock('@/lib/hooks/useChat', () => ({
  useMembers: () => ({ members: mockMembers, loading: false, error: null }),
}));
const mockMembers = [
  { userId: 'ana', displayName: 'Ana' },
  { userId: 'bea', displayName: 'Bea' },
];
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listImportedMessages: async () => [...mockIn].map(([key, m]) => ({ key, authorUserId: m.author, transcription: m.transcription })),
    importChatMessages: (...a: Parameters<typeof mockTexts>) => mockTexts(...a),
    importVoiceNote: (...a: Parameters<typeof mockVoice>) => mockVoice(...a),
  }),
);

const said = (id: number, from: string, over: object) => ({ id, type: 'message', date_unixtime: String(1772359200 + id), from, from_id: `user_${from}`, text: '', ...over });
const RESULT = {
  name: 'Obrador',
  type: 'private_group',
  id: 5,
  messages: [
    said(1, 'Ana P.', { text: 'Hola' }),
    said(2, 'Proveedor', { text: 'Buenas' }),
    said(3, 'Ana P.', { media_type: 'voice_message', file: 'voice_messages/1.ogg', duration_seconds: 5400 }),
    said(4, 'Bea', { media_type: 'voice_message', file: 'voice_messages/2.ogg', duration_seconds: 1800 }),
    said(5, 'AvisosBot', { text: 'Recuerda' }),
  ],
};
/** jsdom-free: what the screen reads of a file is its path and its text. */
const file = (path: string, body: string) => ({ name: path, webkitRelativePath: `ChatExport/${path}`, text: async () => body }) as unknown as File;
const FOLDER = [file('result.json', JSON.stringify(RESULT)), file('voice_messages/1.ogg', 'uno'), file('voice_messages/2.ogg', 'dos')];

const press = (name: string | RegExp) => act(async () => void fireEvent.press(screen.getByRole('button', { name })));
const openFolder = async (files: File[] | null = FOLDER) => {
  mockPick.mockResolvedValueOnce(files);
  await render(<ImportChat />);
  await press('Elegir la carpeta');
};

describe('«Importar conversación»', () => {
  const os = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    mockIn.clear();
    mockRole = 'owner';
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
    Object.assign(globalThis.window ?? globalThis, { addEventListener: jest.fn(), removeEventListener: jest.fn() });
  });
  afterAll(() => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os }));

  it('matches the people by name, brings the texts, and asks before the voice notes', async () => {
    await openFolder();
    expect(screen.getByText('Obrador')).toBeOnTheScreen();
    await press('Importar 2 mensajes');
    expect(mockTexts.mock.calls[0]![2]).toEqual([
      expect.objectContaining({ key: 'telegram:group5:1', author: 'ana', text: 'Hola' }),
      expect.objectContaining({ key: 'telegram:group5:2', author: null, name: 'Proveedor' }),
    ]);

    expect(screen.getByText('2 notas de voz, 2 h')).toBeOnTheScreen();
    expect(screen.getByText(/cuesta unos 0,60 \$\. Es una estimación/)).toBeOnTheScreen();
    expect(mockVoice).not.toHaveBeenCalled();

    await press('Importar las notas de voz');
    expect(mockVoice.mock.calls.map((c) => [c[2].key, c[2].author])).toEqual([
      ['telegram:group5:3', 'ana'],
      ['telegram:group5:4', 'bea'],
    ]);
    expect(await mockVoice.mock.calls[0]![3].text()).toBe('uno');
    await press('Ir a General');
    expect(jest.requireMock('expo-router').router.dismissTo).toHaveBeenCalledWith('/general');
  });

  it('«Ahora no» leaves the voice notes for another day, and the same folder goes on there', async () => {
    await openFolder();
    await press('Importar 2 mensajes');
    await press('Ahora no');
    expect(screen.getByText(/Faltan 2 notas de voz/)).toBeOnTheScreen();
    expect(mockVoice).not.toHaveBeenCalled();
    await screen.unmount();

    await openFolder();
    expect(screen.queryByRole('button', { name: /^Importar/ })).toBeNull();
    await press('Seguir con las notas de voz');
    await press('Importar las notas de voz');
    expect(mockVoice).toHaveBeenCalledTimes(2);
    await screen.unmount();

    await openFolder();
    expect(screen.getByText('Ya está todo en General.')).toBeOnTheScreen();
    expect(mockTexts).toHaveBeenCalledTimes(1);
  });

  it('brings nothing of who is left out', async () => {
    await openFolder();
    const proveedor = screen.getByLabelText('Quién es Proveedor');
    expect(proveedor).toBeOnTheScreen();
    await act(async () => void fireEvent.press(screen.getAllByRole('radio', { name: 'No importar' })[1]!));
    await press('Importar 1 mensaje');
    expect(mockTexts.mock.calls[0]![2].map((t) => t.key)).toEqual(['telegram:group5:1']);
  });

  it('says how many notes failed, and tries only those again', async () => {
    mockVoice.mockRejectedValueOnce(new EngineError('provider_unavailable', 502, 'x'));
    await openFolder();
    await press('Importar 2 mensajes');
    await press('Importar las notas de voz');
    expect(screen.getByText(/1 nota de voz no se ha podido importar/)).toBeOnTheScreen();
    expect(screen.getByText('1 nota de voz, 1 h 30 min')).toBeOnTheScreen();
    mockVoice.mockClear();
    await press('Importar las notas de voz');
    expect(mockVoice.mock.calls.map((c) => c[2].key)).toEqual(['telegram:group5:3']);
    expect(screen.getByText('Ya está en General')).toBeOnTheScreen();
  });

  it('says what is wrong with the wrong folder, and lets the person choose another', async () => {
    await openFolder([file('messages.html', '<html>')]);
    expect(screen.getByText(/está en HTML/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Elegir la carpeta' })).toBeOnTheScreen();
  });

  it('stays as it was when no folder is chosen', async () => {
    await openFolder(null);
    expect(screen.getByRole('button', { name: 'Elegir la carpeta' })).toBeOnTheScreen();
  });

  it('is an owner’s, on a computer', async () => {
    mockRole = 'member';
    await render(<ImportChat />);
    expect(screen.getByText('Solo un propietario puede importar')).toBeOnTheScreen();
    await screen.unmount();
    mockRole = 'owner';
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'ios' });
    await render(<ImportChat />);
    expect(screen.getByText('Hazlo en el ordenador')).toBeOnTheScreen();
  });
});
