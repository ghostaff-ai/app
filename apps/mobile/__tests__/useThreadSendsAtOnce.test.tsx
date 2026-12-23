// The chat feels instant: your message is on screen the moment you send it, marked as being sent, stays there until it
// is stored (sendQueue.ts) and then the stored one takes its place; edits, deletes and pins show at once too, and go back if the server says no.
import type { ChatMessage } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { isSending } from '@/lib/chat';
import { useAgentChat, useDraftChat, useThread } from '@/lib/hooks/useChat';
import { enqueueWords, forgetQueue, retryItem, startSendQueue } from '@/lib/sendQueue';

let mockOnMessage: (m: ChatMessage) => void = () => {};
const mockWords = jest.fn();
const mockEdit = jest.fn();
const mockPin = jest.fn();
let mockHistory: ChatMessage[] = [];

let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `n${++mockIds}` }));
jest.mock('expo-file-system', () => {
  class File {
    exists = true;
    uri = 'file:///x';
    async copy() {}
    delete() {}
  }
  class Directory {
    create() {}
  }
  return { File, Directory, Paths: { document: 'file:///documents' } };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
let mockEngine: object | null = null;
const mockDelete = jest.fn();
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  getThread: async () => ({ id: 't1', agentId: 'a1', pinnedMessage: null }),
  listMessages: async () => mockHistory,
  markThreadRead: async () => {},
  myReadMark: async () => null,
  readByAllUntil: async () => null,
  listReactions: async () => [],
  subscribeToReactions: () => () => {},
  subscribeToThread: (_c: unknown, _t: string, onMessage: (m: ChatMessage) => void) => {
    mockOnMessage = onMessage;
    return () => {};
  },
  sendWords: (...a: unknown[]) => mockWords(...a),
  askAgent: async () => ({ replied: true }),
  editMessage: (...a: unknown[]) => mockEdit(...a),
  pinMessage: (...a: unknown[]) => mockPin(...a),
  deleteMessage: (...a: unknown[]) => mockDelete(...a),
  sendFileToThread: (...a: unknown[]) => mockSendFile(...a),
  sendFileToAgent: (...a: unknown[]) => mockSendFile(...a),
  sendVoiceNote: (...a: unknown[]) => mockSendVoice(...a),
  sendVoiceNoteToThread: (...a: unknown[]) => mockSendVoice(...a),
  transcribeVoiceNote: async () => {},
  listThreads: async () => [],
}));
const mockSendFile = jest.fn();
const mockSendVoice = jest.fn();

const message = (id: string, text: string, at: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  threadId: 't1',
  authorKind: 'person',
  authorUserId: 'me',
  authorAgentId: null,
  authorName: 'Álvaro',
  parts: [{ type: 'text', text }],
  state: 'done',
  steps: [],
  createdAt: at,
  ...extra,
});

/** What a test left without an answer: none is on its way in the next one. */
let unanswered: ((e: unknown) => void)[] = [];
/** A promise this test settles when it wants: the server answering late. */
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(() => {});
  unanswered.push(reject);
  return { promise, resolve, reject };
}

const texts = (ms: ChatMessage[]) => ms.map((m) => (m.parts.find((p) => p.type === 'text') as { text: string }).text);
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  });
/** The id its message will have: the queue's own. */
const idOf = (m: ChatMessage) => m.id.slice('sending:'.length);
let stop = () => {};
const sendAs = () => {
  stop = startSendQueue('me', mockEngine as never);
};
afterEach(async () => {
  for (const reject of unanswered) reject(new Error('the test is over'));
  unanswered = [];
  await settle();
  stop();
  stop = () => {};
  await act(async () => forgetQueue('me'));
});

beforeEach(() => {
  globalThis.fetch = jest.fn(async () => ({ blob: async () => new Blob(['x']) })) as unknown as typeof fetch;
  jest.clearAllMocks();
  mockEngine = { url: 'https://engine' };
  mockHistory = [message('old', 'Buenos días', '2026-12-21T09:00:00Z', { authorKind: 'agent', authorUserId: null, authorAgentId: 'a1', authorName: 'Secretaría' })];
});

describe('a chat sends at once', () => {
  it('shows the message being sent before the server answers, then the stored one in its place', async () => {
    const answer = later<ChatMessage>();
    mockWords.mockReturnValue(answer.promise);
    sendAs();
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    await act(async () => result.current.send('Hola', 'old'));
    const shown = result.current.messages.at(-1)!;
    expect(texts(result.current.messages)).toEqual(['Buenos días', 'Hola']);
    expect(isSending(shown)).toBe(true);
    expect(shown.authorUserId).toBe('me');
    expect(shown.parts[0]).toMatchObject({ type: 'quote', messageId: 'old', text: 'Buenos días' });
    await settle();
    expect(mockWords).toHaveBeenCalledWith({}, { id: idOf(shown), sender: 'me', body: 'Hola', to: { threadId: 't1' }, quote: 'old' });

    await act(async () => answer.resolve(message(idOf(shown), 'Hola', '2026-12-21T09:01:00Z')));
    await settle();
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', idOf(shown)]);
  });

  it('shows it once when Realtime brings it before the answer comes', async () => {
    const answer = later<ChatMessage>();
    mockWords.mockReturnValue(answer.promise);
    sendAs();
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    await act(async () => result.current.send('Hola'));
    const id = idOf(result.current.messages.at(-1)!);
    const stored = message(id, 'Hola', '2026-12-21T09:01:00Z');
    await act(async () => mockOnMessage(stored));
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', id]);
    await act(async () => answer.resolve(stored));
    await settle();
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', id]);
  });

  it('keeps it in the chat when sending fails, also for a chat opened again, until it is stored', async () => {
    mockWords.mockRejectedValueOnce(new Error('sin red'));
    sendAs();
    const first = await renderHook(() => useDraftChat('t1'));
    await settle();
    await act(async () => first.result.current.send('Hola'));
    await settle();
    expect(texts(first.result.current.messages)).toEqual(['Buenos días', 'Hola']);
    await first.unmount();
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    expect(texts(result.current.messages)).toEqual(['Buenos días', 'Hola']);
    const id = idOf(result.current.messages.at(-1)!);
    mockWords.mockResolvedValue(message(id, 'Hola', '2026-12-21T09:01:00Z'));
    await act(async () => retryItem(id));
    await settle();
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', id]);
  });

  it('shows two quick messages in the order they were written', async () => {
    mockWords.mockReturnValue(later<ChatMessage>().promise);
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    await act(async () => {
      void result.current.send('Uno');
      void result.current.send('Dos');
    });
    expect(texts(result.current.messages)).toEqual(['Buenos días', 'Uno', 'Dos']);
  });

  it('says so, rather than losing the words, when there is no chat to send them to yet', async () => {
    const { result } = await renderHook(() => useDraftChat(null));
    await expect(result.current.send('Hola')).rejects.toThrow();
  });

  it('never keeps a message being sent in the phone’s copy of the chat', async () => {
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    await act(async () => result.current.send('Hola'));
    expect(result.current.messages.some(isSending)).toBe(true);
    const { peekCache } = require('@/lib/cache') as typeof import('@/lib/cache');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1_100));
    });
    expect((peekCache<ChatMessage[]>('messages:t1') ?? []).some(isSending)).toBe(false);
  });
});

describe('the message menu acts at once', () => {
  it('shows an edit at once, and puts the words back if the server refuses it', async () => {
    mockHistory = [message('m1', 'Hola', '2026-12-21T09:00:00Z')];
    const answer = later<ChatMessage>();
    mockEdit.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    let edited!: Promise<void>;
    await act(async () => {
      edited = result.current.actions.edit('m1', 'Hola a todos');
    });
    expect(texts(result.current.messages)).toEqual(['Hola a todos']);
    expect(result.current.messages[0]!.editedAt).toBeTruthy();
    await act(async () => {
      answer.reject(new Error('pasaron 15 minutos'));
      await edited.catch(() => {});
    });
    expect(texts(result.current.messages)).toEqual(['Hola']);
    expect(result.current.messages[0]!.editedAt).toBeUndefined();
  });

  it('pins at once, and unpins again if the server refuses it', async () => {
    const answer = later<void>();
    mockPin.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    let pinned!: Promise<void>;
    await act(async () => {
      pinned = result.current.actions.pin('old');
    });
    expect(result.current.head?.pinnedMessage).toBe('old');
    await act(async () => {
      answer.reject(new Error('no'));
      await pinned.catch(() => {});
    });
    expect(result.current.head?.pinnedMessage).toBeNull();
  });

  it('deletes at once, and brings the message back if the server refuses it', async () => {
    mockEngine = { url: 'https://engine' };
    mockHistory = [message('m1', 'Hola', '2026-12-21T09:00:00Z')];
    const answer = later<void>();
    mockDelete.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    let removed!: Promise<void>;
    await act(async () => {
      removed = result.current.actions.remove('m1');
    });
    expect(mockDelete).toHaveBeenCalledWith(mockEngine, 'm1');
    expect(result.current.messages[0]!.deletedAt).toBeTruthy();
    await act(async () => {
      answer.reject(new Error('no'));
      await removed.catch(() => {});
    });
    expect(result.current.messages[0]!.deletedAt).toBeUndefined();
  });
});

describe('the first message to an agent', () => {
  it('shows at once while the chat is opened with it, then the stored one', async () => {
    const answer = later<ChatMessage>();
    mockWords.mockReturnValue(answer.promise);
    mockHistory = [];
    sendAs();
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    expect(result.current.chatId).toBeNull();
    await act(async () => result.current.send('Hola, Secretaría'));
    expect(result.current.loading).toBe(false);
    expect(texts(result.current.messages)).toEqual(['Hola, Secretaría']);
    const id = idOf(result.current.messages[0]!);
    await settle();
    expect(mockWords.mock.calls[0]![1]).toMatchObject({ to: { agentId: 'a1' } });
    await act(async () => answer.resolve(message(id, 'Hola, Secretaría', '2026-12-21T09:00:00Z', { threadId: 'c1' })));
    await settle();
    expect(result.current.chatId).toBe('c1');
    expect(result.current.messages.map((m) => m.id)).toEqual([id]);
  });

  it('can be a photo', async () => {
    mockSendFile.mockReturnValue(later<ChatMessage>().promise);
    mockHistory = [];
    sendAs();
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    await act(async () => result.current.sendFiles([{ data: new Blob(['x']), mediaType: 'image/jpeg', name: 'a.jpg', uri: 'file:///a.jpg' }], ''));
    await settle();
    expect(mockSendFile.mock.calls[0]![1]).toBe('a1');
    expect(isSending(result.current.messages[0]!)).toBe(true);
  });
});

describe('words sent from a card or Cerebro (sendQueue.ts)', () => {
  it("show in the agent's chat with what they are about, whichever way they were sent there", async () => {
    mockHistory = [];
    await enqueueWords('me', 'agent:a1', '¿Seguro?', { about: { decisionId: 'd1', question: '¿Pago?' } });
    await enqueueWords('me', 'agent:a1', '¿Qué es?', { about: { proposal: 'Proveedores' } });
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    expect(result.current.messages.map((m) => m.parts)).toEqual([
      [{ type: 'decision_quote', decisionId: 'd1', question: '¿Pago?' }, { type: 'text', text: '¿Seguro?' }],
      [{ type: 'proposal_quote', agentId: 'a1', title: 'Proveedores' }, { type: 'text', text: '¿Qué es?' }],
    ]);
  });

  it('show in a chat by its id', async () => {
    await enqueueWords('me', 'thread:t1', 'Mejor mañana', { about: { actionId: 'x1' } });
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    expect(texts(result.current.messages)).toEqual(['Buenos días', 'Mejor mañana']);
  });
});

describe('a photo or a voice note shows at once while it uploads', () => {
  const note = { audio: new Blob(['x']), mimeType: 'audio/mp4', durationMs: 4_000, waveform: [0.2, 0.8], file: 'file:///note.m4a' };
  const stored = (id: string, parts: ChatMessage['parts']) => ({ ...message(id, '', '2026-12-21T09:05:00Z'), parts });
  const voice = (id: string) => stored(id, [{ type: 'voice', path: `o/t1/${id}.m4a`, mediaType: 'audio/mp4', durationMs: 4_000, transcription: 'pending' }]);

  it('photos, drawn from the phone, the words with the first, then the stored ones in their place', async () => {
    const up = later<ChatMessage>();
    mockSendFile.mockReturnValueOnce(up.promise).mockReturnValue(later<ChatMessage>().promise);
    sendAs();
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    const file = { data: new Blob(['x']), mediaType: 'image/jpeg', uri: 'file:///factura.jpg', width: 4, height: 3 };
    await act(async () => result.current.sendFiles([{ ...file, name: 'factura.jpg' }, { ...file, name: 'otra.jpg' }], 'la de diciembre', 'old'));
    const [, first, second] = result.current.messages;
    expect(isSending(first!)).toBe(true);
    expect(first!.parts).toEqual([
      expect.objectContaining({ type: 'quote', messageId: 'old' }),
      { type: 'document', path: expect.stringMatching(/^file:/), mediaType: 'image/jpeg', name: 'factura.jpg', size: 1, width: 4, height: 3 },
      { type: 'text', text: 'la de diciembre' },
    ]);
    expect(second!.parts).toEqual([expect.objectContaining({ name: 'otra.jpg' })]);
    const id = idOf(first!);
    await act(async () => up.resolve(stored(id, [{ type: 'document', path: 'o/t1/f1/factura.jpg', mediaType: 'image/jpeg', name: 'factura.jpg', size: 1 }])));
    await settle();
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', id, second!.id]);
  });

  it("a voice note in an agent's chat, with its length and waveform; the box is free before it is stored", async () => {
    const up = later<ChatMessage>();
    mockSendVoice.mockReturnValue(up.promise);
    sendAs();
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    // The agent's chat isn't open yet: the first note opens it.
    await act(async () => result.current.sendVoice(note));
    const shown = result.current.messages.at(-1)!;
    expect(isSending(shown)).toBe(true);
    expect(shown.parts[0]).toMatchObject({ type: 'voice', durationMs: 4_000, waveform: [0.2, 0.8], transcription: 'pending' });
    await act(async () => up.resolve({ ...voice(idOf(shown)), threadId: 'c1' }));
    await settle();
    expect(result.current.messages.map((m) => m.id)).toContain(idOf(shown));
    expect(result.current.messages.some(isSending)).toBe(false);
  });

  it('a voice note that has not gone stays in the chat, and shows once when Realtime brings it first', async () => {
    const up = later<ChatMessage>();
    mockSendVoice.mockReturnValue(up.promise).mockRejectedValueOnce(new Error('offline'));
    sendAs();
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    await act(async () => result.current.sendVoice(note, [], 'old'));
    await settle();
    const shown = result.current.messages.at(-1)!;
    expect(isSending(shown)).toBe(true);
    expect(shown.parts[0]).toMatchObject({ type: 'quote', messageId: 'old' });
    const id = idOf(shown);
    await act(async () => retryItem(id));
    await act(async () => mockOnMessage(voice(id)));
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', id]);
    await act(async () => up.resolve(voice(id)));
    await settle();
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', id]);
  });
});
