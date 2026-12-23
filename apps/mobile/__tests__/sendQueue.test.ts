// What a person sends is never lost and goes by itself: kept on the device the moment it is sent, tried again until it
// is stored, once however many tries it takes. Voice notes first, then words and files, which wait in the same line.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DatabaseCallError, EngineError } from '@ghostaff/shared/services';
import { AppState } from 'react-native';
import * as queue from '@/lib/sendQueue';

const mockSend = jest.fn();
const mockSendToAgent = jest.fn();
const mockWords = jest.fn();
const mockFile = jest.fn();
const mockFileToAgent = jest.fn();
const mockAsk = jest.fn();
const mockTranscribe = jest.fn(async (..._: unknown[]) => {});
const mockDeleteMessage = jest.fn(async (..._: unknown[]) => {});
jest.mock('@/lib/supabase', () => ({ supabase: { the: 'client' } }));
let mockServiceIsBack: (() => void) | null = null;
jest.mock('@/lib/connection', () => ({
  connection: {
    onBack: (l: () => void) => {
      mockServiceIsBack = l;
      return () => (mockServiceIsBack = null);
    },
  },
}));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  sendVoiceNoteToThread: (...a: unknown[]) => mockSend(...a),
  sendVoiceNote: (...a: unknown[]) => mockSendToAgent(...a),
  sendWords: (...a: unknown[]) => mockWords(...a),
  sendFileToThread: (...a: unknown[]) => mockFile(...a),
  sendFileToAgent: (...a: unknown[]) => mockFileToAgent(...a),
  askAgent: (...a: unknown[]) => mockAsk(...a),
  transcribeVoiceNote: (...a: unknown[]) => mockTranscribe(...a),
  deleteMessage: (...a: unknown[]) => mockDeleteMessage(...a),
}));
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `n${++mockIds}` }));
const mockFiles = new Set<string>();
let mockDiskFull = false;
jest.mock('expo-file-system', () => {
  const join = (parts: unknown[]) => parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/');
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async copy(to: File) {
      if (mockDiskFull) throw new Error('disk full');
      mockFiles.add(to.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    create() {}
  }
  return { File, Directory, Paths: { document: new Directory('file:///documents') } };
});

const engine = { url: 'https://engine.test', token: async () => 't' };
const note = (durationMs = 4_000) => ({ audio: new Blob(['x']), mimeType: 'audio/mp4', durationMs, waveform: [0.5], file: 'file:///cache/note.m4a' });
const stored = (id: string, threadId = 'g') => ({ id, threadId, parts: [] });
/** An agent's chat is another than `g`. */
const storedFor = (agentId: string, id: string) => stored(id, `chat-${agentId}`);
const down = () => new EngineError('failed', 500, 'x');
const settle = async () => {
  for (let i = 0; i < 400; i++) await Promise.resolve();
};
const wait = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await settle();
};
const kept = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('ghostaff.sendQueue'));

let stop: () => void = () => {};
let onAppState: (s: string) => void = () => {};
const start = async (owner = 'ana') => {
  stop = queue.startSendQueue(owner, engine);
  await settle();
};

beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => {
    onAppState = h;
    return { remove: jest.fn() };
  }) as never);
  globalThis.fetch = jest.fn(async () => ({ blob: async () => new Blob(['voz']) })) as unknown as typeof fetch;
  mockSend.mockReset().mockImplementation(async (_e, _to, n: { id: string }) => stored(n.id));
  mockSendToAgent.mockReset().mockImplementation(async (_e, to: string, n: { id: string }) => storedFor(to, n.id));
  mockFile.mockReset().mockImplementation(async (_e, _to, f: { id: string }) => stored(f.id));
  mockFileToAgent.mockReset().mockImplementation(async (_e, to: string, f: { id: string }) => storedFor(to, f.id));
  mockWords.mockReset().mockImplementation(async (_c, w: { id: string; to: { agentId?: string } }) => (w.to.agentId ? storedFor(w.to.agentId, w.id) : stored(w.id)));
  mockAsk.mockReset().mockResolvedValue({ replied: true });
  mockTranscribe.mockClear();
  mockDeleteMessage.mockClear();
  mockDiskFull = false;
});
afterEach(async () => {
  stop();
  await queue.forgetQueue('ana');
  await queue.forgetQueue('bea');
  await settle();
  jest.useRealTimers();
});

it('sends a note, asks for its words after, and leaves nothing on the phone', async () => {
  await start();
  const arrived = jest.fn();
  const off = queue.onStored('thread:g', arrived);
  await queue.enqueueNote('ana', 'thread:g', note(), { mentions: ['a1'], quote: { id: 'q1', part: { type: 'quote' } } });
  await settle();
  off();
  const [, to, sent] = mockSend.mock.calls[0]!;
  expect(to).toBe('g');
  expect(sent).toMatchObject({ id: expect.stringMatching(/^n\d+$/), durationMs: 4_000, mimeType: 'audio/mp4', mentions: ['a1'], quote: 'q1', waveform: [0.5] });
  expect(arrived).toHaveBeenCalledWith(stored(sent.id));
  expect(mockTranscribe).toHaveBeenCalledWith(engine, sent.id);
  expect(queue.queuedItems()).toEqual([]);
  expect(await kept()).toEqual([]);
  expect(mockFiles.size).toBe(0);
});

it('goes to an agent by the agent’s id, which opens its chat', async () => {
  await start();
  await queue.enqueueNote('ana', 'agent:a1', note());
  await settle();
  expect(mockSendToAgent.mock.calls[0]![1]).toBe('a1');
  expect(mockSend).not.toHaveBeenCalled();
});

it('tries again by itself, with the same id, until the engine has it', async () => {
  mockSend.mockRejectedValueOnce(down()).mockRejectedValueOnce(new EngineError('unreachable', 0, 'x'));
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  expect(queue.queuedItems()).toMatchObject([{ state: 'waiting', problem: 'Aún no se ha podido enviar. Se enviará sola.' }]);
  await wait(queue.RETRY_MS[0]!);
  expect(mockSend).toHaveBeenCalledTimes(2);
  await wait(queue.RETRY_MS[0]!);
  expect(mockSend).toHaveBeenCalledTimes(2); // the wait grows
  await wait(queue.RETRY_MS[1]!);
  expect(mockSend).toHaveBeenCalledTimes(3);
  expect(new Set(mockSend.mock.calls.map((c) => c[2].id)).size).toBe(1);
  expect(queue.queuedItems()).toEqual([]);
});

it('doesn’t wait when the app comes back to the front', async () => {
  mockSend.mockRejectedValueOnce(down());
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  onAppState('active');
  await settle();
  expect(mockSend).toHaveBeenCalledTimes(2);
  expect(queue.queuedItems()).toEqual([]);
});

it('doesn’t wait when the service answers again, and stops listening with the session', async () => {
  mockSend.mockRejectedValueOnce(down());
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  mockServiceIsBack!();
  await settle();
  expect(mockSend).toHaveBeenCalledTimes(2);
  stop();
  expect(mockServiceIsBack).toBeNull();
});

it('sends a chat’s notes one after another, in the order they were spoken, while other chats go on', async () => {
  mockSend.mockImplementation(async (_e, to: string, n: { id: string }) => {
    if (to === 'g' && mockSend.mock.calls.filter((c) => c[1] === 'g').length === 1) throw down();
    return stored(n.id);
  });
  await start();
  await queue.enqueueNote('ana', 'thread:g', note(1_000));
  await queue.enqueueNote('ana', 'thread:g', note(2_000));
  await queue.enqueueNote('ana', 'thread:h', note(3_000));
  await settle();
  expect(mockSend.mock.calls.map((c) => c[2].durationMs)).toEqual([1_000, 3_000]);
  await wait(queue.RETRY_MS[0]!);
  expect(mockSend.mock.calls.map((c) => c[2].durationMs)).toEqual([1_000, 3_000, 1_000, 2_000]);
});

it('what a closed app left goes when it opens again, for whoever recorded it', async () => {
  await queue.enqueueNote('ana', 'thread:g', note()); // nobody signed in yet: it waits
  await settle();
  const [key] = await kept();
  const id = key!.split(':')[1]!;
  let again!: typeof queue;
  jest.isolateModules(() => {
    again = require('@/lib/sendQueue');
  });
  expect(again.queuedItems()).toEqual([]);
  const stopBea = again.startSendQueue('bea', engine);
  await settle();
  expect(mockSend).not.toHaveBeenCalled();
  stopBea();
  const stopAna = again.startSendQueue('ana', engine);
  await settle();
  expect(mockSend.mock.calls[0]![2].id).toBe(id);
  expect(fetch).toHaveBeenCalledWith(`file:///documents/send-queue/${id}.m4a`);
  expect(await kept()).toEqual([]);
  stopAna();
});

it('a note an older version of the app left waiting, or stopped by an ended sign-in, goes too', async () => {
  const old = { id: 'old', owner: 'ana', dest: 'thread:g', at: '2026-12-23T10:00:00.000Z', mimeType: 'audio/mp4', durationMs: 9_000, waveform: [], mentions: [], quote: null, state: 'failed', problem: 'x', signedOut: true };
  await AsyncStorage.setItem('ghostaff.sendQueue.ana:old', JSON.stringify(old));
  await AsyncStorage.setItem('ghostaff.sendQueue.ana:torn', '{');
  mockFiles.add('file:///documents/send-queue/old.m4a');
  await start();
  expect(mockSend.mock.calls[0]![2]).toMatchObject({ id: 'old', durationMs: 9_000 });
  await AsyncStorage.removeItem('ghostaff.sendQueue.ana:torn');
});

it('stops when the engine refuses it for good, says why, and goes on with the next', async () => {
  mockSend.mockRejectedValueOnce(new EngineError('too_large', 413, 'x'));
  await start();
  await queue.enqueueNote('ana', 'thread:g', note(1_000));
  await queue.enqueueNote('ana', 'thread:g', note(2_000));
  await settle();
  expect(queue.queuedItems()).toMatchObject([{ durationMs: 1_000, state: 'failed', problem: 'La nota es demasiado larga.' }]);
  await wait(120_000);
  expect(mockSend).toHaveBeenCalledTimes(2);
  queue.retryItem(queue.queuedItems()[0]!.id);
  await settle();
  expect(queue.queuedItems()).toEqual([]);
});

it('over the hour’s limit, waits and goes by itself', async () => {
  mockSend.mockRejectedValueOnce(new EngineError('too_many', 429, 'x'));
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  expect(queue.queuedItems()).toMatchObject([{ state: 'waiting', problem: expect.stringContaining('última hora') }]);
  await wait(queue.RETRY_MS[0]!);
  expect(queue.queuedItems()).toEqual([]);
});

it('with the sign-in ended, waits, and goes once they have signed in again', async () => {
  mockSend.mockRejectedValueOnce(new EngineError('unauthorized', 401, 'x'));
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  expect(queue.queuedItems()).toMatchObject([{ state: 'waiting', problem: expect.stringContaining('Tu sesión ha caducado') }]);
  stop();
  await start();
  expect(queue.queuedItems()).toEqual([]);
});

it('discarded, leaves the phone and is never sent', async () => {
  mockSend.mockRejectedValue(down());
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  await queue.discardItem(queue.queuedItems()[0]!.id);
  await wait(120_000);
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(await kept()).toEqual([]);
  expect(mockFiles.size).toBe(0);
});

it('discarded while on its way, is deleted from the chat once it arrives', async () => {
  let arrive!: (m: unknown) => void;
  mockSend.mockReturnValue(new Promise((r) => (arrive = r)));
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  const { id } = queue.queuedItems()[0]!;
  await queue.discardItem(id);
  arrive(stored(id));
  await settle();
  expect(mockDeleteMessage).toHaveBeenCalledWith(engine, id);
  expect(mockTranscribe).not.toHaveBeenCalled();
});

it('rejects when the phone can’t keep it, so whoever recorded it still has it', async () => {
  mockDiskFull = true;
  await start();
  await expect(queue.enqueueNote('ana', 'thread:g', note())).rejects.toThrow('disk full');
  expect(queue.queuedItems()).toEqual([]);
  expect(mockSend).not.toHaveBeenCalled();
});

it('says so when the recording is gone from the phone', async () => {
  await queue.enqueueNote('ana', 'thread:g', note());
  mockFiles.clear();
  await start();
  expect(queue.queuedItems()).toMatchObject([{ state: 'failed', problem: 'No encuentro la grabación en este dispositivo.' }]);
});

const refused = (code: string, status: number, message = 'x') => new DatabaseCallError(code, status, message);
const photo = (n: string) => ({ data: new Blob(['foto']), mediaType: 'image/jpeg', name: `${n}.jpg`, uri: `file:///cache/${n}.jpg`, width: 4, height: 3 });
const bodies = () => mockWords.mock.calls.map((c) => c[1].body);

describe('words', () => {
  it('are in the queue at once, go as whoever wrote them, and their agent is asked to answer', async () => {
    await start();
    const saved = queue.enqueueWords('ana', 'agent:a1', 'Hola', { quote: { id: 'q1', part: { type: 'quote' } }, about: { decisionId: 'd1', question: '¿Pago?' } });
    expect(queue.queuedItems()).toMatchObject([{ kind: 'words', body: 'Hola', state: 'waiting', problem: null }]);
    await saved;
    await settle();
    expect(mockWords).toHaveBeenCalledWith({ the: 'client' }, { id: expect.stringMatching(/^n\d+$/), sender: 'ana', body: 'Hola', to: { agentId: 'a1' }, quote: 'q1', decisionId: 'd1' });
    expect(mockAsk).toHaveBeenCalledWith(engine, 'chat-a1');
    expect(queue.queuedItems()).toEqual([]);
    expect(await kept()).toEqual([]);
  });

  it('are on the device before they go: a closed app sends them, with the same id, when it opens', async () => {
    mockWords.mockReturnValue(new Promise(() => {}));
    await start();
    await queue.enqueueWords('ana', 'thread:g', 'Hola');
    await settle();
    const { id } = mockWords.mock.calls[0]![1];
    let again!: typeof queue;
    jest.isolateModules(() => {
      again = require('@/lib/sendQueue');
    });
    mockWords.mockReset().mockImplementation(async (_c, w: { id: string }) => stored(w.id));
    const stopAgain = again.startSendQueue('ana', engine);
    await settle();
    expect(mockWords.mock.calls[0]![1]).toMatchObject({ id, body: 'Hola' });
    stopAgain();
    await wait(30_000); // the app that closed gives up on its try
  });

  it('wait in line with voice notes and files, in the order all were sent, even in the same instant', async () => {
    const order: string[] = [];
    const took = (what: string) => async (_a: unknown, b: { id: string }, c?: { id: string }) => (order.push(what), stored((c ?? b).id));
    mockWords.mockImplementation(took('words'));
    mockSend.mockRejectedValueOnce(down()).mockImplementation(took('voice') as never);
    mockFile.mockImplementation(took('file') as never);
    await start();
    void queue.enqueueNote('ana', 'thread:g', note());
    void queue.enqueueWords('ana', 'thread:g', 'uno');
    void queue.enqueueFiles('ana', 'thread:g', [photo('a')]);
    void queue.enqueueWords('ana', 'thread:g', 'dos');
    await settle();
    expect(order).toEqual([]); // the note went first and failed: nothing passes it
    const ats = queue.queuedItems().map((n) => n.at);
    expect(new Set(ats).size).toBe(4);
    expect([...ats].sort()).toEqual(ats);
    await wait(queue.RETRY_MS[0]!);
    expect(order).toEqual(['voice', 'words', 'file', 'words']);
  });

  it('about a card, sent to its chat by its id, wait in line with the rest of its agent’s chat', async () => {
    queue.knowAgentChat('t9', 'a9');
    mockWords.mockRejectedValueOnce(refused('', 0));
    await start();
    await queue.enqueueWords('ana', 'agent:a9', 'antes');
    await queue.enqueueWords('ana', 'thread:t9', 'sobre la tarjeta', { about: { actionId: 'x1' } });
    await settle();
    expect(bodies()).toEqual(['antes']);
    await wait(queue.RETRY_MS[0]!);
    expect(bodies()).toEqual(['antes', 'antes', 'sobre la tarjeta']);
    expect(mockWords.mock.calls[2]![1]).toMatchObject({ to: { agentId: 'a9' }, actionId: 'x1' });
  });

  it.each([
    ['nothing answered', refused('', 0)],
    ['the database is down', refused('57P03', 503)],
    ['the session ended', refused('PGRST301', 401)],
    ['asked as nobody, the session being renewed', refused('42501', 401, 'permission denied for function send_message')],
    ['somebody else is signed in', refused('28000', 403)],
    ['a database without the function yet', refused('PGRST202', 404)],
    ['a page of a proxy', new EngineError('failed', 404, 'x')],
  ])('wait and go by themselves when %s', async (_why, e) => {
    mockWords.mockRejectedValueOnce(e);
    await start();
    await queue.enqueueWords('ana', 'thread:g', 'Hola');
    await settle();
    expect(queue.queuedItems()).toMatchObject([{ state: 'waiting', problem: expect.any(String) }]);
    await wait(queue.RETRY_MS[0]!);
    expect(queue.queuedItems()).toEqual([]);
  });

  it.each([
    ['they may not write there', refused('42501', 403, 'you may not write in this thread'), 'No puedes escribir en esta conversación.'],
    ['the decision is gone', refused('P0002', 400, 'decision not found'), 'Esto ya no existe. Vuelve atrás y actualiza.'],
  ])('stop and say why when %s, keep the text, and can be tried again', async (_why, e, problem) => {
    mockWords.mockRejectedValueOnce(e);
    await start();
    await queue.enqueueWords('ana', 'thread:g', 'Hola');
    await settle();
    expect(queue.queuedItems()).toMatchObject([{ state: 'failed', problem, body: 'Hola' }]);
    await wait(120_000);
    expect(mockWords).toHaveBeenCalledTimes(1);
    queue.retryItem(queue.queuedItems()[0]!.id);
    await settle();
    expect(queue.queuedItems()).toEqual([]);
  });

  it('that get no answer at all are tried again', async () => {
    mockWords.mockReturnValueOnce(new Promise(() => {}));
    await start();
    await queue.enqueueWords('ana', 'thread:g', 'Hola');
    await settle();
    await wait(30_000);
    expect(queue.queuedItems()).toMatchObject([{ state: 'waiting', problem: expect.stringContaining('Se enviará solo') }]);
    await wait(queue.RETRY_MS[0]!);
    expect(new Set(mockWords.mock.calls.map((c) => c[1].id)).size).toBe(1);
    expect(queue.queuedItems()).toEqual([]);
  });

  it('of one person never go while another is signed in, and are still there when they are back', async () => {
    mockWords.mockRejectedValueOnce(refused('', 0));
    await start();
    await queue.enqueueWords('ana', 'thread:g', 'De Ana');
    await settle();
    stop();
    await start('bea');
    await queue.enqueueWords('bea', 'thread:g', 'De Bea');
    await wait(120_000);
    expect(mockWords.mock.calls.slice(1).map((c) => [c[1].body, c[1].sender])).toEqual([['De Bea', 'bea']]);
    stop();
    await start();
    expect(mockWords.mock.calls.at(-1)![1]).toMatchObject({ body: 'De Ana', sender: 'ana' });
  });

  it('with an app password among them are refused, and never touch the device', async () => {
    const write = jest.spyOn(AsyncStorage, 'setItem');
    write.mockClear();
    expect(() => queue.enqueueWords('ana', 'thread:g', 'la clave es qwrt zxcv bnmk plkj')).toThrow('contraseña');
    expect(() => queue.enqueueFiles('ana', 'thread:g', [photo('a')], { caption: 'qwrtzxcvbnmkplkj' })).toThrow('contraseña');
    await settle();
    expect(queue.queuedItems()).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  });

  it('that can’t be written down still go, and say closing the app would lose them', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    mockWords.mockRejectedValueOnce(refused('', 0));
    await start();
    await queue.enqueueWords('ana', 'thread:g', 'Hola');
    await settle();
    expect(queue.queuedItems()).toMatchObject([{ volatile: true, state: 'waiting' }]);
    await wait(queue.RETRY_MS[0]!);
    expect(queue.queuedItems()).toEqual([]);
  });

  it('discarded after a try whose answer was lost are deleted from the chat, in case they got there', async () => {
    mockWords.mockRejectedValue(refused('', 0));
    await start();
    await queue.enqueueWords('ana', 'thread:g', 'Hola');
    await settle();
    const { id } = queue.queuedItems()[0]!;
    await queue.discardItem(id);
    expect(mockDeleteMessage).toHaveBeenCalledWith(engine, id);
    expect(await kept()).toEqual([]);
  });
});

describe('photos and files', () => {
  it('sent together go in order, the words and the quote with the first, and are answered once', async () => {
    await start();
    await queue.enqueueFiles('ana', 'agent:a1', [photo('a'), photo('b'), photo('c')], { caption: ' las tres ', quote: { id: 'q1', part: { type: 'quote' } } });
    await settle();
    expect(mockFileToAgent.mock.calls.map((c) => [c[1], c[2].name, c[2].caption, c[2].quote])).toEqual([
      ['a1', 'a.jpg', 'las tres', 'q1'],
      ['a1', 'b.jpg', undefined, null],
      ['a1', 'c.jpg', undefined, null],
    ]);
    expect(mockFileToAgent.mock.calls[0]![2]).toMatchObject({ sender: 'ana', mediaType: 'image/jpeg', width: 4, height: 3 });
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(mockFiles.size).toBe(0);
  });

  it('are copied, so they are drawn and sent from there though the picker’s own goes', async () => {
    mockFile.mockRejectedValueOnce(down());
    await start();
    await queue.enqueueFiles('ana', 'thread:g', [{ ...photo('a'), name: 'Presupuesto feria.PDF', mediaType: 'application/pdf' }]);
    await settle();
    const [item] = queue.queuedItems();
    expect(queue.localUriOf(item!)).toBe(`file:///documents/send-queue/${item!.id}.pdf`);
    expect(mockFiles).toEqual(new Set([`file:///documents/send-queue/${item!.id}.pdf`]));
    expect(item).toMatchObject({ problem: 'Aún no se ha podido enviar. Se enviará solo.' });
  });

  it('one refused doesn’t hold those after it, nor keep the agent from answering them', async () => {
    mockFile.mockRejectedValueOnce(new EngineError('too_large', 413, 'x'));
    await start();
    await queue.enqueueFiles('ana', 'thread:g', [photo('a'), photo('b')], { caption: 'mira' });
    await settle();
    expect(queue.queuedItems()).toMatchObject([{ name: 'a.jpg', caption: 'mira', state: 'failed', problem: 'Pasa de 25 MB.' }]);
    expect(mockAsk).toHaveBeenCalledTimes(1);
  });

  it('with words too long for a caption’s header send them first, whole, on their own', async () => {
    const long = 'ñ'.repeat(3_000);
    await start();
    await queue.enqueueFiles('ana', 'thread:g', [photo('a')], { caption: long, quote: { id: 'q1', part: { type: 'quote' } } });
    await settle();
    expect(mockWords.mock.calls[0]![1]).toMatchObject({ body: long, quote: 'q1' });
    expect(mockFile.mock.calls[0]![2]).toMatchObject({ caption: undefined, quote: null });
    expect(mockAsk).toHaveBeenCalledTimes(1);
  });

  it('that can’t be copied still go while the app is open', async () => {
    mockDiskFull = true;
    await start();
    await queue.enqueueFiles('ana', 'thread:g', [photo('a')]);
    await settle();
    expect(mockFile).toHaveBeenCalledTimes(1);
    expect(queue.queuedItems()).toEqual([]);
  });
});

describe('asking the agent to answer', () => {
  it('that didn’t get there is asked again when the app comes back, without a second message', async () => {
    mockAsk.mockRejectedValueOnce(new EngineError('unreachable', 0, 'x'));
    await start();
    await queue.enqueueWords('ana', 'thread:g', 'Hola');
    await settle();
    expect(mockAsk).toHaveBeenCalledTimes(1);
    onAppState('active');
    await settle();
    expect(mockAsk).toHaveBeenCalledTimes(2);
    expect(mockWords).toHaveBeenCalledTimes(1);
    onAppState('active');
    await settle();
    expect(mockAsk).toHaveBeenCalledTimes(2);
    expect(await kept()).toEqual([]);
  });
});
