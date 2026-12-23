// A voice note is never lost and goes by itself: kept on the phone the moment it is let go, tried again until the
// engine has it, once however many tries it takes.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EngineError } from '@ghostaff/shared/services';
import { AppState } from 'react-native';
import * as queue from '@/lib/sendQueue';

const mockSend = jest.fn();
const mockSendToAgent = jest.fn();
const mockTranscribe = jest.fn(async (..._: unknown[]) => {});
const mockDeleteMessage = jest.fn(async (..._: unknown[]) => {});
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  sendVoiceNoteToThread: (...a: unknown[]) => mockSend(...a),
  sendVoiceNote: (...a: unknown[]) => mockSendToAgent(...a),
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
const stored = (id: string) => ({ id, threadId: 'g', parts: [] });
const down = () => new EngineError('failed', 500, 'x');
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const wait = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await settle();
};
const kept = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('ghostaff.sendQueue.'));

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
  for (const m of [mockSend, mockSendToAgent]) m.mockReset().mockImplementation(async (_e, _to, n: { id: string }) => stored(n.id));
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
  const off = queue.onNoteStored('thread:g', arrived);
  await queue.enqueueNote('ana', 'thread:g', note(), { mentions: ['a1'], quote: { id: 'q1', part: { type: 'quote' } } });
  await settle();
  off();
  const [, to, sent] = mockSend.mock.calls[0]!;
  expect(to).toBe('g');
  expect(sent).toMatchObject({ id: expect.stringMatching(/^n\d+$/), durationMs: 4_000, mimeType: 'audio/mp4', mentions: ['a1'], quote: 'q1', waveform: [0.5] });
  expect(arrived).toHaveBeenCalledWith(stored(sent.id));
  expect(mockTranscribe).toHaveBeenCalledWith(engine, sent.id);
  expect(queue.queuedNotes()).toEqual([]);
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
  expect(queue.queuedNotes()).toMatchObject([{ state: 'waiting', problem: 'Aún no se ha podido enviar. Se enviará sola.' }]);
  await wait(queue.RETRY_MS[0]!);
  expect(mockSend).toHaveBeenCalledTimes(2);
  await wait(queue.RETRY_MS[0]!);
  expect(mockSend).toHaveBeenCalledTimes(2); // the wait grows
  await wait(queue.RETRY_MS[1]!);
  expect(mockSend).toHaveBeenCalledTimes(3);
  expect(new Set(mockSend.mock.calls.map((c) => c[2].id)).size).toBe(1);
  expect(queue.queuedNotes()).toEqual([]);
});

it('doesn’t wait when the app comes back to the front', async () => {
  mockSend.mockRejectedValueOnce(down());
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  onAppState('active');
  await settle();
  expect(mockSend).toHaveBeenCalledTimes(2);
  expect(queue.queuedNotes()).toEqual([]);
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
  expect(again.queuedNotes()).toEqual([]);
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

it('stops when the engine refuses it for good, says why, and goes on with the next', async () => {
  mockSend.mockRejectedValueOnce(new EngineError('too_large', 413, 'x'));
  await start();
  await queue.enqueueNote('ana', 'thread:g', note(1_000));
  await queue.enqueueNote('ana', 'thread:g', note(2_000));
  await settle();
  expect(queue.queuedNotes()).toMatchObject([{ durationMs: 1_000, state: 'failed', problem: 'La nota es demasiado larga.' }]);
  await wait(120_000);
  expect(mockSend).toHaveBeenCalledTimes(2);
  queue.retryNote(queue.queuedNotes()[0]!.id);
  await settle();
  expect(queue.queuedNotes()).toEqual([]);
});

it('over the hour’s limit, waits and goes by itself', async () => {
  mockSend.mockRejectedValueOnce(new EngineError('too_many', 429, 'x'));
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  expect(queue.queuedNotes()).toMatchObject([{ state: 'waiting', problem: expect.stringContaining('última hora') }]);
  await wait(queue.RETRY_MS[0]!);
  expect(queue.queuedNotes()).toEqual([]);
});

it('with the sign-in ended, waits for the person to sign in again', async () => {
  mockSend.mockRejectedValueOnce(new EngineError('unauthorized', 401, 'x'));
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  expect(queue.queuedNotes()).toMatchObject([{ state: 'failed', problem: expect.stringContaining('Tu sesión ha caducado') }]);
  stop();
  await start();
  expect(queue.queuedNotes()).toEqual([]);
});

it('discarded, leaves the phone and is never sent', async () => {
  mockSend.mockRejectedValue(down());
  await start();
  await queue.enqueueNote('ana', 'thread:g', note());
  await settle();
  await queue.discardNote(queue.queuedNotes()[0]!.id);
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
  const { id } = queue.queuedNotes()[0]!;
  await queue.discardNote(id);
  arrive(stored(id));
  await settle();
  expect(mockDeleteMessage).toHaveBeenCalledWith(engine, id);
  expect(mockTranscribe).not.toHaveBeenCalled();
});

it('rejects when the phone can’t keep it, so whoever recorded it still has it', async () => {
  mockDiskFull = true;
  await start();
  await expect(queue.enqueueNote('ana', 'thread:g', note())).rejects.toThrow('disk full');
  expect(queue.queuedNotes()).toEqual([]);
  expect(mockSend).not.toHaveBeenCalled();
});

it('says so when the recording is gone from the phone', async () => {
  await queue.enqueueNote('ana', 'thread:g', note());
  mockFiles.clear();
  await start();
  expect(queue.queuedNotes()).toMatchObject([{ state: 'failed', problem: 'No encuentro la grabación en este dispositivo.' }]);
});
