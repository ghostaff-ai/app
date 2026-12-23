import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineError, askAgent, joinTyping, linkPreview, sendVoiceNote, subscribeToReactions, subscribeToThread } from '../src/services';

// Realtime and the network are true externals: a fake channel stands in for
// supabase-js's, driven with the statuses realtime-js reports. realtime-js
// (through phoenix's Channel) rejoins by itself after CHANNEL_ERROR and
// TIMED_OUT and reports SUBSCRIBED again; a CLOSED channel is dead.

type Status = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED';

interface FakeChannel {
  topic: string;
  params: unknown;
  report: (status: Status, err?: Error) => void;
  /** What the server says about the channel (realtime's `system` event). */
  system: (payload: { extension: string; status: string }) => void;
  send: ReturnType<typeof vi.fn>;
  removed: boolean;
  closed: boolean;
  /** Something the channel hears: a row that changed, a broadcast. */
  deliver: (type: 'postgres_changes' | 'broadcast', payload: unknown) => void;
}

function fakeClient() {
  const channels: FakeChannel[] = [];
  const client = {
    // As supabase-js: a topic that is still open gives back its channel, not a new one.
    channel: vi.fn((topic: string, params?: unknown) => {
      const open = channels.find((c) => c.topic === topic && !c.closed);
      if (open) return open;
      let subscribed = false;
      const heard: Array<{ type: string; f: (payload: unknown) => void }> = [];
      let cb: ((s: Status, err?: Error) => void) | undefined;
      let onSystem: FakeChannel['system'] | undefined;
      const ch: FakeChannel & { on: (type: string, filter: unknown, f: FakeChannel['system']) => unknown; subscribe: (c: typeof cb) => unknown } = {
        topic,
        params,
        removed: false,
        closed: false,
        report: (s, err) => {
          if (s === 'CLOSED') ch.closed = true;
          cb?.(s, err);
        },
        deliver: (type, payload) => heard.filter((h) => h.type === type).forEach((h) => h.f(payload)),
        send: vi.fn(),
        system: (p) => onSystem?.(p),
        on: (type, _filter, f) => {
          // As supabase-js, once subscribed.
          if (subscribed && type === 'postgres_changes') throw new Error(`cannot add \`${type}\` callbacks for ${topic} after \`subscribe()\`.`);
          if (type === 'system') onSystem = f;
          else heard.push({ type, f: f as unknown as (payload: unknown) => void });
          return ch;
        },
        subscribe: (c) => {
          subscribed = true;
          cb = c;
          return ch;
        },
      };
      channels.push(ch);
      return ch;
    }),
    // As supabase-js: leaving closes the channel, which reports CLOSED.
    removeChannel: vi.fn(async (ch: FakeChannel) => {
      ch.removed = true;
      ch.report('CLOSED');
      return 'ok';
    }),
  };
  return { client: client as unknown as SupabaseClient, channels, raw: client };
}

describe('subscribeToThread when the connection has trouble', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reports an error or a timeout, and catches up when realtime-js has rejoined', () => {
    const { client, channels } = fakeClient();
    const onLive = vi.fn();
    const onTrouble = vi.fn();
    subscribeToThread(client, 't1', () => {}, onLive, undefined, onTrouble);
    channels[0]!.report('SUBSCRIBED');
    channels[0]!.report('CHANNEL_ERROR', new Error('socket closed'));
    channels[0]!.report('TIMED_OUT');
    expect(onTrouble.mock.calls).toEqual([['error'], ['timeout']]);
    channels[0]!.report('SUBSCRIBED');
    expect(onLive).toHaveBeenCalledTimes(2);
    // realtime-js rejoins the same channel: no second one.
    expect(channels).toHaveLength(1);
    expect(console.warn).toHaveBeenCalled();
  });

  it('catches up again once the database feeds the channel, which comes after SUBSCRIBED', () => {
    const { client, channels } = fakeClient();
    const onLive = vi.fn();
    const stop = subscribeToThread(client, 't1', () => {}, onLive);
    channels[0]!.report('SUBSCRIBED');
    expect(onLive).toHaveBeenCalledTimes(1);
    channels[0]!.system({ extension: 'postgres_changes', status: 'error' });
    channels[0]!.system({ extension: 'system', status: 'ok' });
    expect(onLive).toHaveBeenCalledTimes(1);
    channels[0]!.system({ extension: 'postgres_changes', status: 'ok' });
    expect(onLive).toHaveBeenCalledTimes(2);
    stop();
    channels[0]!.system({ extension: 'postgres_changes', status: 'ok' });
    expect(onLive).toHaveBeenCalledTimes(2);
  });

  it('opens a new channel when the server closes this one, and catches up', () => {
    const { client, channels } = fakeClient();
    const onLive = vi.fn();
    const onTrouble = vi.fn();
    subscribeToThread(client, 't1', () => {}, onLive, undefined, onTrouble);
    channels[0]!.report('SUBSCRIBED');
    channels[0]!.report('CLOSED');
    expect(onTrouble).toHaveBeenCalledWith('closed');
    expect(channels).toHaveLength(1);
    vi.advanceTimersByTime(1_000);
    expect(channels).toHaveLength(2);
    expect(channels[1]!.topic).toBe('thread:t1');
    channels[1]!.report('SUBSCRIBED');
    expect(onLive).toHaveBeenCalledTimes(2);
  });

  it('waits longer each time a new channel closes again', () => {
    const { client, channels } = fakeClient();
    subscribeToThread(client, 't1', () => {});
    channels[0]!.report('CLOSED');
    vi.advanceTimersByTime(1_000);
    channels[1]!.report('CLOSED');
    vi.advanceTimersByTime(1_000);
    expect(channels).toHaveLength(2);
    vi.advanceTimersByTime(4_000);
    expect(channels).toHaveLength(3);
  });

  it('ignores what an old channel says once it has been replaced', () => {
    const { client, channels } = fakeClient();
    const onLive = vi.fn();
    subscribeToThread(client, 't1', () => {}, onLive);
    channels[0]!.report('CLOSED');
    vi.advanceTimersByTime(1_000);
    channels[0]!.report('SUBSCRIBED');
    expect(onLive).not.toHaveBeenCalled();
  });

  it('stays closed once stopped: its own CLOSED and a pending reopen are ignored', () => {
    const { client, channels, raw } = fakeClient();
    const onTrouble = vi.fn();
    const stop = subscribeToThread(client, 't1', () => {}, undefined, undefined, onTrouble);
    stop();
    expect(raw.removeChannel).toHaveBeenCalledWith(channels[0]);
    vi.advanceTimersByTime(60_000);
    expect(channels).toHaveLength(1);
    expect(onTrouble).not.toHaveBeenCalled();

    const stop2 = subscribeToThread(client, 't2', () => {});
    channels[1]!.report('CLOSED');
    stop2();
    vi.advanceTimersByTime(60_000);
    expect(channels).toHaveLength(2);
  });
});

// On the web the screens under the one shown stay mounted: from Dirección to another chat and back to
// Dirección, her chat is there twice (2026-12-23, «Algo ha fallado» on opening a chat).
describe('the same chat open on two screens', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const removed = { eventType: 'DELETE', old: { message_id: 'm1', user_id: 'u2', emoji: '👍' } };

  it('opens, and both hear what changes', () => {
    const { client, channels } = fakeClient();
    const under = vi.fn();
    const shown = vi.fn();
    subscribeToReactions(client, 't1', under);
    subscribeToReactions(client, 't1', shown);
    expect(channels).toHaveLength(1);
    channels[0]!.deliver('postgres_changes', removed);
    expect(under).toHaveBeenCalledTimes(1);
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it('stays live for the one left when the other closes, and closes with the last', () => {
    const { client, channels, raw } = fakeClient();
    const under = vi.fn();
    const shown = vi.fn();
    const stopUnder = subscribeToReactions(client, 't1', under);
    const stopShown = subscribeToReactions(client, 't1', shown);
    stopShown();
    stopShown();
    expect(raw.removeChannel).not.toHaveBeenCalled();
    channels[0]!.deliver('postgres_changes', removed);
    expect(under).toHaveBeenCalledTimes(1);
    expect(shown).not.toHaveBeenCalled();
    stopUnder();
    expect(channels[0]!.removed).toBe(true);
    subscribeToReactions(client, 't1', shown);
    expect(channels).toHaveLength(2);
  });

  it('tells the one that joins a live channel that it is live, and both when it comes back', async () => {
    const { client, channels } = fakeClient();
    const under = vi.fn();
    const shown = vi.fn();
    const gone = vi.fn();
    subscribeToThread(client, 't1', () => {}, under);
    channels[0]!.report('SUBSCRIBED');
    subscribeToThread(client, 't1', () => {}, shown);
    subscribeToThread(client, 't1', () => {}, gone)();
    await Promise.resolve();
    expect(under).toHaveBeenCalledTimes(1);
    expect(shown).toHaveBeenCalledTimes(1);
    expect(gone).not.toHaveBeenCalled();
    channels[0]!.report('CLOSED');
    vi.advanceTimersByTime(1_000);
    channels[1]!.report('SUBSCRIBED');
    expect(under).toHaveBeenCalledTimes(2);
    expect(shown).toHaveBeenCalledTimes(2);
  });

  it('typing is heard on both, and leaving one keeps the other', () => {
    const { client, channels } = fakeClient();
    const under = vi.fn();
    const shown = vi.fn();
    const me = { userId: 'u1', name: 'Ana' };
    joinTyping(client, 't1', me, under);
    const typing = joinTyping(client, 't1', me, shown);
    typing.leave();
    channels[0]!.deliver('broadcast', { payload: { userId: 'u2', name: 'Luis', kind: 'typing' } });
    expect(under).toHaveBeenCalledWith([{ userId: 'u2', name: 'Luis', kind: 'typing' }]);
    expect(shown).not.toHaveBeenCalled();
  });
});

describe('subscribeToReactions and joinTyping when the connection has trouble', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reactions say when they are live again, so the screen can catch up', () => {
    const { client, channels } = fakeClient();
    const onLive = vi.fn();
    const onTrouble = vi.fn();
    subscribeToReactions(client, 't1', () => {}, onLive, onTrouble);
    channels[0]!.report('SUBSCRIBED');
    channels[0]!.report('CLOSED');
    vi.advanceTimersByTime(1_000);
    channels[1]!.report('SUBSCRIBED');
    expect(onLive).toHaveBeenCalledTimes(2);
    expect(onTrouble).toHaveBeenCalledWith('closed');
    expect(channels[1]!.topic).toBe('reactions:t1');
  });

  it('typing speaks on the new channel after a close, with the same config', () => {
    const { client, channels } = fakeClient();
    const typing = joinTyping(client, 't1', { userId: 'u1', name: 'Ana' }, () => {});
    channels[0]!.report('CLOSED');
    vi.advanceTimersByTime(1_000);
    typing.say('typing');
    expect(channels[0]!.send).not.toHaveBeenCalled();
    expect(channels[1]!.send).toHaveBeenCalledWith({ type: 'broadcast', event: 'typing', payload: { userId: 'u1', name: 'Ana', kind: 'typing' } });
    expect(channels[1]!.params).toEqual(channels[0]!.params);
    typing.leave();
    expect(channels[1]!.removed).toBe(true);
  });
});

describe('engine calls that never answer', () => {
  const engine = { url: 'https://engine.test', token: async () => 'tok' };

  /** A fetch that answers only when aborted, as a hung connection does. */
  const hangingFetch = vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })));
      }),
  );

  beforeEach(() => {
    vi.useFakeTimers();
    hangingFetch.mockClear();
    vi.stubGlobal('fetch', hangingFetch);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives up on a plain call after 30 s with an EngineError timeout', async () => {
    const out = linkPreview(engine, 'https://x.test').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(hangingFetch.mock.calls[0]![1].signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const err = await out;
    expect(err).toBeInstanceOf(EngineError);
    expect(err).toMatchObject({ code: 'timeout', status: 0 });
  });

  it('gives an upload two minutes', async () => {
    const out = sendVoiceNote(engine, 'a', { audio: new Blob([]), mimeType: 'audio/mp4', durationMs: 1 }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(119_999);
    expect(hangingFetch.mock.calls[0]![1].signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await out).toMatchObject({ code: 'timeout' });
  });

  it('waits for an agent as long as the engine itself may run (15 min)', async () => {
    const out = askAgent(engine, 't1').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(899_999);
    expect(hangingFetch.mock.calls[0]![1].signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await out).toMatchObject({ code: 'timeout' });
  });

  it('times out a body that stops arriving after the headers', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const body = new ReadableStream({
        start(controller) {
          init.signal?.addEventListener('abort', () => controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        },
      });
      return new Response(body, { status: 200 });
    });
    const out = linkPreview(engine, 'https://x.test').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await out).toMatchObject({ code: 'timeout' });
  });

  it('still answers a quick call, and clears its timer', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ url: 'u', title: 't' }), { status: 200 }));
    expect(await linkPreview(engine, 'u')).toMatchObject({ title: 't' });
    expect(vi.getTimerCount()).toBe(0);
  });
});
