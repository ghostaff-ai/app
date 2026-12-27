import { describe, expect, it, vi } from 'vitest';
import { HANDOFF_EVENTS } from '@ghostaff/shared';
import { MAX_PAYLOAD_BYTES, joinRelay, type RelayClient } from '../src/relay';

type Status = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED';

function fake() {
  const handlers = new Map<string, (m: { payload: unknown }) => void>();
  let report: (s: Status, e?: Error) => void = () => {};
  const send = vi.fn(async () => 'ok');
  const channel = {
    on: (_type: 'broadcast', filter: { event: string }, f: (m: { payload: unknown }) => void) => {
      handlers.set(filter.event, f);
      return channel;
    },
    subscribe: (cb: typeof report) => {
      order.push('subscribe');
      report = cb;
      return channel;
    },
    send,
    unsubscribe: vi.fn(async () => 'ok'),
  };
  const created: Array<{ url: string; opts: any }> = [];
  const channelCalls: Array<{ topic: string; opts: unknown }> = [];
  const disconnect = vi.fn();
  const order: string[] = [];
  const setAuth = vi.fn(async () => {
    await Promise.resolve();
    order.push('token set');
  });
  const create = (url: string, opts: any): RelayClient => {
    created.push({ url, opts });
    return { channel: (topic: string, o: unknown) => (channelCalls.push({ topic, opts: o }), channel as never), setAuth, disconnect } as never;
  };
  return { create, created, channelCalls, handlers, send, channel, disconnect, order, report: (s: Status, e?: Error) => report(s, e) };
}

const relay = { url: 'https://x.supabase.co', apikey: 'anon', token: 'jwt-1', topic: 'handoff:abc' };

async function join(f: ReturnType<typeof fake>, onTrouble = vi.fn()) {
  const p = joinRelay(relay, onTrouble, f.create);
  await vi.waitFor(() => expect(f.order).toContain('subscribe'));
  f.report('SUBSCRIBED');
  return { link: await p, onTrouble };
}

describe('joinRelay', () => {
  it('joins the topic private, without self, with the token as its access token', async () => {
    const f = fake();
    await join(f);
    expect(f.created[0]!.url).toBe('https://x.supabase.co/realtime/v1');
    expect(f.created[0]!.opts.params.apikey).toBe('anon');
    expect(await f.created[0]!.opts.accessToken()).toBe('jwt-1');
    expect(f.channelCalls[0]).toEqual({ topic: 'handoff:abc', opts: { config: { private: true, broadcast: { self: false } } } });
  });

  it('sets the token before it subscribes: the first join carries it, not the apikey alone', async () => {
    const f = fake();
    await join(f);
    expect(f.order).toEqual(['token set', 'subscribe']);
  });

  it('hands a phone message to its handler', async () => {
    const f = fake();
    const { link } = await join(f);
    const got = vi.fn();
    link.on('hello', got);
    f.handlers.get('hello')!({ payload: { width: 390, height: 844, dpr: 3 } });
    expect(got).toHaveBeenCalledWith({ width: 390, height: 844, dpr: 3 });
  });

  it('drops events outside the protocol, and the runner’s own, before any handler', async () => {
    const f = fake();
    await join(f);
    // One source per fact: the events listened to are the shared protocol's phone → runner ones.
    expect([...f.handlers.keys()].sort()).toEqual([...HANDOFF_EVENTS.phoneToRunner].sort());
  });

  it('drops a payload over 2 MB before any handler', async () => {
    const f = fake();
    const { link } = await join(f);
    const got = vi.fn();
    link.on('input', got);
    f.handlers.get('input')!({ payload: { kind: 'text', text: 'x'.repeat(MAX_PAYLOAD_BYTES + 1) } });
    expect(got).not.toHaveBeenCalled();
    f.handlers.get('input')!({ payload: { kind: 'text', text: 'ok' } });
    expect(got).toHaveBeenCalledTimes(1);
  });

  it('sends an event as a broadcast', async () => {
    const f = fake();
    const { link } = await join(f);
    await link.send('focus', { editable: true, password: false });
    expect(f.send).toHaveBeenCalledWith({ type: 'broadcast', event: 'focus', payload: { editable: true, password: false } });
  });

  it('rejects a send that was not delivered', async () => {
    const f = fake();
    const { link } = await join(f);
    f.send.mockResolvedValueOnce('timed out');
    await expect(link.send('focus', { editable: true, password: false })).rejects.toThrow(/focus.*timed out/);
    f.send.mockResolvedValueOnce('error');
    await expect(link.send('focus', { editable: true, password: false })).rejects.toThrow(/error/);
  });

  it('reports trouble, and a rejoin is not a new link', async () => {
    const f = fake();
    const { onTrouble } = await join(f);
    f.report('CHANNEL_ERROR');
    f.report('TIMED_OUT');
    f.report('CLOSED');
    expect(onTrouble.mock.calls.map((c) => c[0])).toEqual(['error', 'timeout', 'closed']);
    f.report('SUBSCRIBED');
    expect(f.created).toHaveLength(1);
  });

  it('rejects when the first join fails', async () => {
    const f = fake();
    const p = joinRelay(relay, vi.fn(), f.create);
    await vi.waitFor(() => expect(f.order).toContain('subscribe'));
    f.report('CHANNEL_ERROR', new Error('denied'));
    await expect(p).rejects.toThrow(/denied/);
    expect(f.disconnect).toHaveBeenCalled();
  });

  it('close leaves the channel and disconnects', async () => {
    const f = fake();
    const { link, onTrouble } = await join(f);
    f.channel.unsubscribe.mockImplementationOnce(async () => {
      f.report('CLOSED');
      return 'ok';
    });
    await link.close();
    expect(f.channel.unsubscribe).toHaveBeenCalled();
    expect(f.disconnect).toHaveBeenCalled();
    // Its own goodbye is not trouble.
    expect(onTrouble).not.toHaveBeenCalled();
  });
});
