// The chat feels instant: your message is on screen the moment you send it, marked as being sent, and
// the stored one takes its place; edits, deletes and pins show at once too, and go back if the server says no.
import type { ChatMessage } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { isSending } from '@/lib/chat';
import { useAgentChat, useDraftChat, useThread } from '@/lib/hooks/useChat';
import { retryNote, startSendQueue } from '@/lib/sendQueue';

let mockOnMessage: (m: ChatMessage) => void = () => {};
const mockPost = jest.fn();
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
  postMessage: (...a: unknown[]) => mockPost(...a),
  editMessage: (...a: unknown[]) => mockEdit(...a),
  pinMessage: (...a: unknown[]) => mockPin(...a),
  deleteMessage: (...a: unknown[]) => mockDelete(...a),
  sendFileToThread: (...a: unknown[]) => mockSendFile(...a),
  sendVoiceNote: (...a: unknown[]) => mockSendVoice(...a),
  sendVoiceNoteToThread: (...a: unknown[]) => mockSendVoice(...a),
  transcribeVoiceNote: async () => {},
  listThreads: async () => [],
  chatWith: (...a: unknown[]) => mockChatWith(...a),
}));
const mockChatWith = jest.fn();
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

/** A promise this test settles when it wants: the server answering late. */
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const texts = (ms: ChatMessage[]) => ms.map((m) => (m.parts.find((p) => p.type === 'text') as { text: string }).text);
const settle = () => act(async () => {});

beforeEach(() => {
  globalThis.fetch = jest.fn(async () => ({ blob: async () => new Blob(['x']) })) as unknown as typeof fetch;
  jest.clearAllMocks();
  mockEngine = null;
  mockHistory = [message('old', 'Buenos días', '2026-12-21T09:00:00Z', { authorKind: 'agent', authorUserId: null, authorAgentId: 'a1', authorName: 'Secretaría' })];
});

describe('useThread sends at once', () => {
  it('shows the message being sent before the server answers, then the stored one in its place', async () => {
    const answer = later<ChatMessage>();
    mockPost.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    let sent!: Promise<void>;
    await act(async () => {
      sent = result.current.send('Hola', 'old');
    });
    const shown = result.current.messages.at(-1)!;
    expect(texts(result.current.messages)).toEqual(['Buenos días', 'Hola']);
    expect(isSending(shown)).toBe(true);
    expect(shown.authorUserId).toBe('me');
    expect(shown.parts[0]).toMatchObject({ type: 'quote', messageId: 'old', text: 'Buenos días' });
    expect(mockPost).toHaveBeenCalledWith({}, 't1', 'Hola', 'old');

    await act(async () => {
      answer.resolve(message('m2', 'Hola', '2026-12-21T09:01:00Z'));
      await sent;
    });
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', 'm2']);
  });

  it('shows it once when Realtime brings it before post_message answers', async () => {
    const answer = later<ChatMessage>();
    mockPost.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    let sent!: Promise<void>;
    await act(async () => {
      sent = result.current.send('Hola');
    });
    const stored = message('m2', 'Hola', '2026-12-21T09:01:00Z');
    await act(async () => mockOnMessage(stored));
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', 'm2']);
    await act(async () => {
      answer.resolve(stored);
      await sent;
    });
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', 'm2']);
  });

  it('takes it away and rejects when sending fails, so the box can give the words back', async () => {
    const answer = later<ChatMessage>();
    mockPost.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    let sent!: Promise<void>;
    await act(async () => {
      sent = result.current.send('Hola');
    });
    expect(result.current.messages).toHaveLength(2);
    let failed: unknown;
    await act(async () => {
      answer.reject(new Error('sin red'));
      await sent.catch((e: unknown) => (failed = e));
    });
    expect(failed).toEqual(new Error('sin red'));
    expect(result.current.messages.map((m) => m.id)).toEqual(['old']);
  });

  it('sends two quick messages in the order they were written', async () => {
    const first = later<ChatMessage>();
    mockPost.mockReturnValueOnce(first.promise).mockResolvedValueOnce(message('m3', 'Dos', '2026-12-21T09:02:00Z'));
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    let one!: Promise<void>;
    let two!: Promise<void>;
    await act(async () => {
      one = result.current.send('Uno');
      two = result.current.send('Dos');
    });
    expect(texts(result.current.messages)).toEqual(['Buenos días', 'Uno', 'Dos']);
    // The second waits for the first.
    expect(mockPost).toHaveBeenCalledTimes(1);
    await act(async () => {
      first.resolve(message('m2', 'Uno', '2026-12-21T09:01:00Z'));
      await one;
      await two;
    });
    expect(mockPost.mock.calls.map((c) => c[2])).toEqual(['Uno', 'Dos']);
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', 'm2', 'm3']);
  });

  it('never keeps a message being sent in the phone’s copy of the chat', async () => {
    const answer = later<ChatMessage>();
    mockPost.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    await act(async () => {
      void result.current.send('Hola').catch(() => {});
    });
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
    mockChatWith.mockReturnValue(answer.promise);
    mockHistory = [];
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    expect(result.current.chatId).toBeNull();
    let sent!: Promise<void>;
    await act(async () => {
      sent = result.current.send('Hola, Secretaría');
    });
    expect(result.current.loading).toBe(false);
    expect(texts(result.current.messages)).toEqual(['Hola, Secretaría']);
    expect(isSending(result.current.messages[0]!)).toBe(true);
    await act(async () => {
      answer.resolve(message('m1', 'Hola, Secretaría', '2026-12-21T09:00:00Z'));
      await sent;
    });
    expect(result.current.chatId).toBe('t1');
    expect(result.current.messages.map((m) => m.id)).toEqual(['m1']);
  });

  it('takes it away when the chat could not be opened', async () => {
    mockChatWith.mockRejectedValue(new Error('sin red'));
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    await act(async () => {
      await result.current.send('Hola').catch(() => {});
    });
    expect(result.current.messages).toEqual([]);
  });
});

describe('words sent from another screen (outbox.ts)', () => {
  const { sendThrough } = require('@/lib/outbox') as typeof import('@/lib/outbox');
  const describe_ = (e: unknown) => (e as Error).message;

  it("show in the agent's chat being sent, open it once stored, and show the stored one in their place", async () => {
    mockHistory = [];
    const stored = later<ChatMessage>();
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    let sending!: Promise<unknown>;
    await act(async () => {
      sending = sendThrough('agent:a1', '¿Cuánto gastamos?', () => stored.promise, { describe: describe_ });
    });
    expect(result.current.loading).toBe(false);
    expect(texts(result.current.messages)).toEqual(['¿Cuánto gastamos?']);
    expect(isSending(result.current.messages[0]!)).toBe(true);
    await act(async () => {
      stored.resolve(message('m1', '¿Cuánto gastamos?', '2026-12-21T09:00:00Z'));
      await sending;
    });
    expect(result.current.chatId).toBe('t1');
    expect(result.current.messages.map((m) => m.id)).toEqual(['m1']);
  });

  it('say in the chat that they failed, and leave it', async () => {
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    await act(async () => {
      await sendThrough('agent:a1', 'Hola', () => Promise.reject(new Error('sin red')), { describe: describe_ });
    });
    expect(result.current.messages).toEqual([]);
    expect(result.current.error).toBe('No se ha enviado «Hola». sin red');
  });

  it('show once when Realtime brings the stored one first', async () => {
    const stored = later<ChatMessage>();
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    await act(async () => {
      void sendThrough('thread:t1', 'Mejor mañana', () => stored.promise, { describe: describe_ });
    });
    expect(texts(result.current.messages)).toEqual(['Buenos días', 'Mejor mañana']);
    await act(async () => mockOnMessage(message('m9', 'Mejor mañana', new Date().toISOString())));
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', 'm9']);
    // Stored: nothing of it is left on its way for the tests after.
    await act(async () => stored.resolve(message('m9', 'Mejor mañana', new Date().toISOString())));
  });
});

describe('a photo or a voice note shows at once while it uploads', () => {
  const note = { audio: new Blob(['x']), mimeType: 'audio/mp4', durationMs: 4_000, waveform: [0.2, 0.8], file: 'file:///note.m4a' };
  const stored = (id: string, parts: ChatMessage['parts']) => ({ ...message(id, '', '2026-12-21T09:05:00Z'), parts });

  it('a photo, drawn from the phone, with its words, then the stored one in its place', async () => {
    mockEngine = { url: 'https://engine' };
    const up = later<ChatMessage>();
    mockSendFile.mockReturnValue(up.promise);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    let sending!: Promise<void>;
    await act(async () => {
      sending = result.current.sendFile({ data: new Blob(['x']), mediaType: 'image/jpeg', name: 'factura.jpg', caption: 'la de diciembre', width: 4, height: 3 }, 'file:///factura.jpg');
    });
    const shown = result.current.messages.at(-1)!;
    expect(isSending(shown)).toBe(true);
    expect(shown.parts).toEqual([
      { type: 'document', path: 'file:///factura.jpg', mediaType: 'image/jpeg', name: 'factura.jpg', size: 1, width: 4, height: 3 },
      { type: 'text', text: 'la de diciembre' },
    ]);
    await act(async () => {
      up.resolve(stored('f1', [{ type: 'document', path: 'o/t1/f1/factura.jpg', mediaType: 'image/jpeg', name: 'factura.jpg', size: 1 }]));
      await sending;
    });
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', 'f1']);
  });

  it('a file that fails to upload leaves the chat, and the promise says so', async () => {
    mockEngine = { url: 'https://engine' };
    mockSendFile.mockRejectedValue(new Error('offline'));
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    await act(async () => {
      await expect(result.current.sendFile({ data: new Blob(['x']), mediaType: 'application/pdf', name: 'a.pdf' })).rejects.toThrow('offline');
    });
    expect(result.current.messages.map((m) => m.id)).toEqual(['old']);
  });

  const uploads = () => {
    mockEngine = { url: 'https://engine' };
    const up = later<ChatMessage>();
    mockSendVoice.mockReturnValue(up.promise);
    return up;
  };
  const voice = (id: string) => stored(id, [{ type: 'voice', path: `o/t1/${id}.m4a`, mediaType: 'audio/mp4', durationMs: 4_000, transcription: 'pending' }]);

  it("a voice note in an agent's chat, with its length and waveform; the box is free before it is stored", async () => {
    const up = uploads();
    const stop = startSendQueue('me', mockEngine as never);
    const { result } = await renderHook(() => useAgentChat('o1', 'a1'));
    await settle();
    // The agent's chat isn't open yet: the first note opens it.
    await act(async () => {
      await result.current.sendVoice(note);
    });
    const shown = result.current.messages.at(-1)!;
    expect(isSending(shown)).toBe(true);
    expect(shown.parts[0]).toMatchObject({ type: 'voice', durationMs: 4_000, waveform: [0.2, 0.8], transcription: 'pending' });
    const id = shown.id.slice('sending:'.length);
    await act(async () => up.resolve(voice(id)));
    expect(result.current.messages.map((m) => m.id)).toContain(id);
    expect(result.current.messages.some(isSending)).toBe(false);
    stop();
  });

  it('a voice note that has not gone stays in the chat, and shows once when Realtime brings it first', async () => {
    const up = uploads();
    mockSendVoice.mockReturnValueOnce(Promise.reject(new Error('offline')));
    const stop = startSendQueue('me', mockEngine as never);
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    await act(async () => {
      await result.current.sendVoice(note, 'old');
    });
    await settle();
    const shown = result.current.messages.at(-1)!;
    expect(isSending(shown)).toBe(true);
    expect(shown.parts[0]).toMatchObject({ type: 'quote', messageId: 'old' });
    const id = shown.id.slice('sending:'.length);
    await act(async () => retryNote(id));
    await act(async () => mockOnMessage(voice(id)));
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', id]);
    await act(async () => up.resolve(voice(id)));
    expect(result.current.messages.map((m) => m.id)).toEqual(['old', id]);
    stop();
  });
});
