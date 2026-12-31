import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FrameMessage, handoffTopic, isBrowserPart, motivoWithoutTags } from '../src/index';
import { endHandoff, joinHandoff, openHandoffRelay, readHandoff } from '../src/services/handoffs';

const ROW = {
  id: 'h-1',
  agent_id: 'a-1',
  motivo: 'Entra en tu banco',
  status: 'live',
  open_by: '2026-12-20T10:10:00Z',
  control_until: '2026-12-20T10:25:00Z',
  reason: null,
};
const HANDOFF = { id: 'h-1', agentId: 'a-1', motivo: 'Entra en tu banco', status: 'live', openBy: '2026-12-20T10:10:00Z', controlUntil: '2026-12-20T10:25:00Z', reason: null };

describe('motivoWithoutTags', () => {
  it('takes the level tags out as the database does, nested ones too, and trims', () => {
    // The same motivo as browser_handoffs.test.sql's, with the same result.
    expect(motivoWithoutTags('Resuelve el CAPTCHA <nivel>urgente</nivel> <niv<nivel>el>te_necesita</niv</nivel>el>')).toBe('Resuelve el CAPTCHA urgente te_necesita');
    expect(motivoWithoutTags(' <AVISO></Nivel> ')).toBe('');
    expect(motivoWithoutTags('Entra en <b>tu</b> banco')).toBe('Entra en <b>tu</b> banco');
  });
});

describe('isBrowserPart', () => {
  const part = { type: 'navegador', handoffId: 'h-1', motivo: 'x', personId: 'p', personName: 'Ana', status: 'waiting', openBy: '2026-12-20T10:10:00Z', controlUntil: null };
  it('accepts the part the database writes', () => {
    expect(isBrowserPart(part)).toBe(true);
  });
  it('refuses one without a handoffId, or of another type', () => {
    expect(isBrowserPart({ type: 'navegador', motivo: 'x' })).toBe(false);
    expect(isBrowserPart({ ...part, type: 'text' })).toBe(false);
  });
});

function rpcClient(row: unknown, error: unknown = null) {
  const single = vi.fn(async () => ({ data: row, error }));
  const rpc = vi.fn(() => ({ single }));
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

describe('hand-off services', () => {
  it('joinHandoff calls join_browser_handoff and returns the camel-cased row', async () => {
    const { client, rpc } = rpcClient(ROW);
    expect(await joinHandoff(client, 'h-1')).toEqual(HANDOFF);
    expect(rpc).toHaveBeenCalledWith('join_browser_handoff', { target: 'h-1' });
  });

  it('endHandoff calls end_browser_handoff with { target, done, why }', async () => {
    const { client, rpc } = rpcClient({ ...ROW, status: 'cancelled', reason: 'No puedo' });
    const h = await endHandoff(client, 'h-1', { done: false, reason: 'No puedo' });
    expect(rpc).toHaveBeenCalledWith('end_browser_handoff', { target: 'h-1', done: false, why: 'No puedo' });
    expect(h.status).toBe('cancelled');
    await endHandoff(client, 'h-1', { done: true });
    expect(rpc).toHaveBeenLastCalledWith('end_browser_handoff', { target: 'h-1', done: true, why: null });
  });

  it('throws what the database refuses', async () => {
    const { client } = rpcClient(null, new Error('this hand-off is over'));
    await expect(joinHandoff(client, 'h-1')).rejects.toThrow('this hand-off is over');
  });

  it('readHandoff reads the row through its policy, null when it is not there', async () => {
    const maybeSingle = vi.fn(async (): Promise<{ data: typeof ROW | null; error: null }> => ({ data: ROW, error: null }));
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    expect(await readHandoff({ from } as unknown as SupabaseClient, 'h-1')).toEqual(HANDOFF);
    expect(from).toHaveBeenCalledWith('browser_handoffs');
    expect(eq).toHaveBeenCalledWith('id', 'h-1');
    maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect(await readHandoff({ from } as unknown as SupabaseClient, 'h-2')).toBeNull();
  });
});

type Status = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED';

function relayClient() {
  let report: ((s: Status) => void) | undefined;
  const handlers = new Map<string, (m: { payload: unknown }) => void>();
  const send = vi.fn();
  const ch = {
    on: (_type: string, filter: { event: string }, f: (m: { payload: unknown }) => void) => {
      handlers.set(filter.event, f);
      return ch;
    },
    subscribe: (cb: (s: Status) => void) => {
      report = cb;
      return ch;
    },
    send,
  };
  const channel = vi.fn(() => ch);
  const client = { channel, removeChannel: vi.fn(async () => 'ok') } as unknown as SupabaseClient;
  return { client, channel, send, report: (s: Status) => report?.(s), hear: (event: string, payload: unknown) => handlers.get(event)?.({ payload }) };
}

const HELLO = { width: 390, height: 700, dpr: 3 };
const FRAME: FrameMessage = { seq: 1, jpeg: 'AAAA', width: 390, height: 700 };
const sent = (send: ReturnType<typeof vi.fn>, event: string) => send.mock.calls.filter(([m]) => m.event === event);

describe('openHandoffRelay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function open() {
    const t = relayClient();
    const on = { frame: vi.fn(), focus: vi.fn(), control: vi.fn(), link: vi.fn(), trouble: vi.fn() };
    const relay = openHandoffRelay(t.client, 'h-1', on);
    relay.hello(HELLO);
    return { ...t, on, relay };
  }

  it('joins the private channel handoff:<id> without echoing itself', () => {
    const { channel } = open();
    expect(channel).toHaveBeenCalledWith(handoffTopic('h-1'), { config: { private: true, broadcast: { self: false } } });
  });

  it('says hello on every SUBSCRIBED, including a rejoin', () => {
    const { send, report, hear } = open();
    report('SUBSCRIBED');
    expect(sent(send, 'hello')).toHaveLength(1);
    expect(sent(send, 'hello')[0]![0]).toEqual({ type: 'broadcast', event: 'hello', payload: HELLO });
    hear('frame', FRAME);
    report('CHANNEL_ERROR');
    report('SUBSCRIBED');
    expect(sent(send, 'hello')).toHaveLength(2);
  });

  it('re-sends hello every 2 s until the first frame arrives', () => {
    const { send, report, hear, on } = open();
    report('SUBSCRIBED');
    vi.advanceTimersByTime(6000);
    expect(sent(send, 'hello')).toHaveLength(4);
    hear('frame', FRAME);
    expect(on.frame).toHaveBeenCalledWith(FRAME);
    vi.advanceTimersByTime(10_000);
    expect(sent(send, 'hello')).toHaveLength(4);
  });

  it('after a rejoin, re-sends hello every 2 s again until a frame arrives on it', () => {
    const { send, report, hear } = open();
    report('SUBSCRIBED');
    hear('frame', FRAME);
    report('CHANNEL_ERROR');
    report('SUBSCRIBED');
    expect(sent(send, 'hello')).toHaveLength(2);
    // The rejoin's hello may be lost as the first one could: it is repeated.
    vi.advanceTimersByTime(4000);
    expect(sent(send, 'hello')).toHaveLength(4);
    hear('frame', FRAME);
    vi.advanceTimersByTime(10_000);
    expect(sent(send, 'hello')).toHaveLength(4);
  });

  it('says hello again when the screen changes, every 2 s until a frame answers', () => {
    const { send, report, hear, relay } = open();
    // Before joining it only waits for it.
    expect(sent(send, 'hello')).toHaveLength(0);
    report('SUBSCRIBED');
    hear('frame', FRAME);
    relay.hello({ ...HELLO, height: 400 });
    vi.advanceTimersByTime(2000);
    expect(sent(send, 'hello').slice(1).map(([m]) => m.payload.height)).toEqual([400, 400]);
    hear('frame', FRAME);
    vi.advanceTimersByTime(10_000);
    expect(sent(send, 'hello')).toHaveLength(3);
  });

  it('stops re-sending hello on leave()', () => {
    const { send, report, relay, client } = open();
    report('SUBSCRIBED');
    relay.leave();
    vi.advanceTimersByTime(10_000);
    expect(sent(send, 'hello')).toHaveLength(1);
    expect(client.removeChannel).toHaveBeenCalled();
  });

  it('passes focus on, reports trouble, and relays input, seen and end', () => {
    const { send, report, hear, on, relay } = open();
    report('SUBSCRIBED');
    hear('focus', { editable: true, password: false });
    expect(on.focus).toHaveBeenCalledWith({ editable: true, password: false });
    const control = { id: 1, kind: 'date', label: '', field: 'date', value: '' };
    hear('control', control);
    expect(on.control).toHaveBeenCalledWith(control);
    hear('link', { opened: false });
    expect(on.link).toHaveBeenCalledWith({ opened: false });
    report('TIMED_OUT');
    expect(on.trouble).toHaveBeenCalledWith('timeout');
    relay.input({ kind: 'tap', x: 1, y: 2 });
    relay.seen(7);
    relay.end();
    expect(send).toHaveBeenCalledWith({ type: 'broadcast', event: 'input', payload: { kind: 'tap', x: 1, y: 2 } });
    expect(send).toHaveBeenCalledWith({ type: 'broadcast', event: 'seen', payload: { seq: 7 } });
    expect(send).toHaveBeenCalledWith({ type: 'broadcast', event: 'end', payload: {} });
  });
});
