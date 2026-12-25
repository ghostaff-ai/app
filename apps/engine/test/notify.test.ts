import { generateKeyPairSync } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { ChatStore, ChatThreadHead } from '../src/chat';
import { supabaseChatStore } from '../src/chatStore';
import { supabaseJobStore } from '../src/jobsStore';
import {
  type Candidate,
  type DailyRow,
  drainOutbox,
  drainSoon,
  MAX_ATTEMPTS,
  type OutboxRow,
  type OutboxStore,
  planDaily,
  pushFromEnv,
  pushTick,
  supabaseOutboxStore,
} from '../src/notify';
import type { Device, Outcome, Push, PushTransport } from '../src/push/transport';
import { NO_TOOLS, step } from '../src/tools';
import type { VoiceNoteStore } from '../src/voiceNotes';

const phone = (token: string, clears = true): Device => ({ token, platform: 'android', apnsEnvironment: null, bundleId: 'club.ordago.ghostaff', clears });

const row = (p: Partial<OutboxRow> = {}): OutboxRow => ({
  id: 'r1',
  userId: 'u1',
  orgId: 'o1',
  kind: 'reply',
  title: 'Ana',
  body: 'Te ha contestado',
  data: { kind: 'reply' },
  collapseId: 't1',
  attempts: 0,
  fromDevice: null,
  ...p,
});

interface Memory {
  store: OutboxStore;
  closed: Record<string, string>;
  retried: Record<string, string>;
  forgotten: string[];
  queued: DailyRow[];
  dueAsked: number;
}

function memory(rows: OutboxRow[], devices: Record<string, Device[]>): Memory {
  const m: Memory = {
    closed: {},
    retried: {},
    forgotten: [],
    queued: [],
    dueAsked: 0,
    store: {
      claim: async (max) => rows.slice(0, max),
      devicesOf: async (userId) => devices[userId] ?? [],
      finish: async (id, outcome) => {
        m.closed[id] = outcome;
      },
      retryLater: async (id, error) => {
        m.retried[id] = error;
      },
      forgetToken: async (token) => {
        m.forgotten.push(token);
      },
      dailyCandidates: async () => [],
      queueDaily: async (r) => {
        m.queued.push(...r);
      },
      queueDue: async () => {
        m.dueAsked += 1;
        return 0;
      },
    },
  };
  return m;
}

/** A transport that answers per token, and remembers what it was asked to send. */
function scripted(byToken: Record<string, Outcome>): PushTransport & { sent: { device: Device; push: Push }[] } {
  const sent: { device: Device; push: Push }[] = [];
  return {
    sent,
    send: async (device, push) => {
      sent.push({ device, push });
      return byToken[device.token] ?? 'retry';
    },
  };
}

describe('drainOutbox', () => {
  it('sends to every device and closes the row as sent', async () => {
    const m = memory([row()], { u1: [phone('a'), phone('b')] });
    const t = scripted({ a: 'delivered', b: 'delivered' });
    expect(await drainOutbox(m.store, t)).toEqual({ sent: 1, skipped: 0, retried: 0 });
    expect(m.closed).toEqual({ r1: 'sent' });
    expect(t.sent.map((s) => s.device.token)).toEqual(['a', 'b']);
    expect(t.sent[0]!.push).toEqual({ title: 'Ana', body: 'Te ha contestado', data: { kind: 'reply' }, collapseId: 't1' });
  });

  it("a chat read on one phone is told silently to the others whose app takes it, with when it left", async () => {
    const m = memory([row({ kind: 'clear', title: '', body: '', data: { kind: 'clear', thread: 't1' }, fromDevice: 'read-here' })], {
      u1: [phone('read-here'), phone('old-app', false), phone('other')],
    });
    const t = scripted({ other: 'delivered' });
    const before = Date.now();
    expect(await drainOutbox(m.store, t)).toEqual({ sent: 1, skipped: 0, retried: 0 });
    expect(t.sent.map((s) => s.device.token)).toEqual(['other']);
    const { data, ...rest } = t.sent[0]!.push;
    expect(rest).toEqual({ title: '', body: '', collapseId: 't1', silent: true });
    expect(data).toMatchObject({ kind: 'clear', thread: 't1' });
    expect(Number(data.sentAt)).toBeGreaterThanOrEqual(before);
  });

  it('closes a row as no_device when the person has no phone', async () => {
    const m = memory([row()], {});
    const t = scripted({});
    expect(await drainOutbox(m.store, t)).toEqual({ sent: 0, skipped: 1, retried: 0 });
    expect(m.closed).toEqual({ r1: 'no_device' });
    expect(t.sent).toEqual([]);
  });

  it('forgets a dead token and still counts the row sent when another device got it', async () => {
    const m = memory([row()], { u1: [phone('dead'), phone('ok')] });
    expect(await drainOutbox(m.store, scripted({ dead: 'dead', ok: 'delivered' }))).toEqual({ sent: 1, skipped: 0, retried: 0 });
    expect(m.forgotten).toEqual(['dead']);
    expect(m.closed).toEqual({ r1: 'sent' });
  });

  it('retries later when nothing was delivered, and does not close the row', async () => {
    const m = memory([row({ attempts: 1 })], { u1: [phone('a')] });
    expect(await drainOutbox(m.store, scripted({ a: 'retry' }))).toEqual({ sent: 0, skipped: 0, retried: 1 });
    expect(Object.keys(m.retried)).toEqual(['r1']);
    expect(m.closed).toEqual({});
  });

  it('retries when the only device is dead: the row has nobody left, but dead is not a delivery', async () => {
    const m = memory([row()], { u1: [phone('dead')] });
    expect(await drainOutbox(m.store, scripted({ dead: 'dead' }))).toEqual({ sent: 0, skipped: 0, retried: 1 });
    expect(m.forgotten).toEqual(['dead']);
  });

  it('gives up on the fifth failure', async () => {
    const m = memory([row({ attempts: MAX_ATTEMPTS - 1 })], { u1: [phone('a')] });
    expect(await drainOutbox(m.store, scripted({ a: 'retry' }))).toEqual({ sent: 0, skipped: 1, retried: 0 });
    expect(m.closed).toEqual({ r1: 'gave_up' });
    expect(m.retried).toEqual({});
  });

  it('treats a transport that throws as a retry, and carries on with the next row', async () => {
    const m = memory([row({ id: 'r1' }), row({ id: 'r2', userId: 'u2' })], { u1: [phone('boom')], u2: [phone('ok')] });
    const t: PushTransport = {
      send: async (d) => {
        if (d.token === 'boom') throw new Error('socket hang up');
        return 'delivered';
      },
    };
    expect(await drainOutbox(m.store, t)).toEqual({ sent: 1, skipped: 0, retried: 1 });
    expect(m.retried.r1).toContain('socket hang up');
    expect(m.closed).toEqual({ r2: 'sent' });
  });

  it('claims at most max rows, 100 by default', async () => {
    let asked = 0;
    const m = memory([], {});
    m.store.claim = async (max) => {
      asked = max;
      return [];
    };
    await drainOutbox(m.store, scripted({}));
    expect(asked).toBe(100);
    await drainOutbox(m.store, scripted({}), { max: 7 });
    expect(asked).toBe(7);
  });
});

describe('planDaily', () => {
  const cand = (p: Partial<Candidate> = {}): Candidate => ({
    userId: 'u1',
    timeZone: 'Europe/Madrid',
    dailyHour: 9,
    orgId: 'o1',
    orgName: 'Órdago',
    waiting: 3,
    news: 0,
    newsAgent: null,
    newsAgentId: null,
    ...p,
  });
  // November: Madrid is UTC+1, New York UTC-5.
  const at = (iso: string) => new Date(iso);

  it('plans nothing before 09:00 local', () => {
    expect(planDaily(at('2026-11-25T07:59:00Z'), [cand()])).toEqual([]);
  });

  it('plans one row at 09:00 local, for Madrid’s date', () => {
    expect(planDaily(at('2026-11-25T08:00:00Z'), [cand()])).toEqual([
      {
        userId: 'u1',
        localDay: '2026-11-25',
        orgId: 'o1',
        title: 'Órdago',
        body: '3 decisiones te esperan',
        data: { kind: 'daily', orgId: 'o1', route: '/decisiones' },
      },
    ]);
  });

  it('uses the person’s own zone: the same instant is 03:00 in New York', () => {
    expect(planDaily(at('2026-11-25T08:00:00Z'), [cand({ timeZone: 'America/New_York' })])).toEqual([]);
    expect(planDaily(at('2026-11-25T14:00:00Z'), [cand({ timeZone: 'America/New_York' })])).toHaveLength(1);
  });

  it('is still due at 11:59 and no longer at 12:00', () => {
    expect(planDaily(at('2026-11-25T10:59:00Z'), [cand()])).toHaveLength(1);
    expect(planDaily(at('2026-11-25T11:00:00Z'), [cand()])).toEqual([]);
  });

  it('comes at the hour the person chose', () => {
    expect(planDaily(at('2026-11-25T06:00:00Z'), [cand({ dailyHour: 7 })])).toHaveLength(1);
    expect(planDaily(at('2026-11-25T05:59:00Z'), [cand({ dailyHour: 7 })])).toEqual([]);
    expect(planDaily(at('2026-11-25T09:00:00Z'), [cand({ dailyHour: 7 })])).toEqual([]);
  });

  it('never goes out past midnight, which would be the next day\'s second one', () => {
    expect(planDaily(at('2026-11-25T22:30:00Z'), [cand({ dailyHour: 23 })])).toHaveLength(1);
    expect(planDaily(at('2026-11-25T23:10:00Z'), [cand({ dailyHour: 23 })])).toEqual([]);
    expect(planDaily(at('2026-11-25T23:10:00Z'), [cand({ dailyHour: 22 })])).toEqual([]);
  });

  it('takes the date from the local clock, not UTC', () => {
    const [r] = planDaily(at('2026-11-25T20:30:00Z'), [cand({ timeZone: 'Pacific/Auckland' })]);
    expect(r!.localDay).toBe('2026-11-26');
  });

  it('uses the singular for one decision', () => {
    expect(planDaily(at('2026-11-25T08:00:00Z'), [cand({ waiting: 1 })])[0]!.body).toBe('1 decisión te espera');
  });

  it('sums several organisations into one row without an orgId', () => {
    const rows = planDaily(at('2026-11-25T08:00:00Z'), [
      cand({ orgId: 'o1', orgName: 'Órdago', waiting: 2 }),
      cand({ orgId: 'o2', orgName: 'Zoo', waiting: 3 }),
    ]);
    expect(rows).toEqual([
      {
        userId: 'u1',
        localDay: '2026-11-25',
        orgId: null,
        title: 'Ghostaff',
        body: '5 decisiones te esperan en 2 organizaciones',
        data: { kind: 'daily', route: '/decisiones' },
      },
    ]);
  });

  it('adds the news nobody was told of, by count', () => {
    expect(planDaily(at('2026-11-25T08:00:00Z'), [cand({ waiting: 2, news: 12, newsAgent: 'Releaser', newsAgentId: 'a1' })])[0]!.body).toBe(
      '2 decisiones te esperan · 12 novedades',
    );
  });

  it('names the one agent of news alone, and a tap opens its chat', () => {
    const [r] = planDaily(at('2026-11-25T08:00:00Z'), [cand({ waiting: 0, news: 12, newsAgent: 'Releaser', newsAgentId: 'a1' })]);
    expect(r).toMatchObject({ body: 'Releaser: 12 novedades', data: { kind: 'daily', orgId: 'o1', route: '/chat/a1' } });
    expect(planDaily(at('2026-11-25T08:00:00Z'), [cand({ waiting: 0, news: 1, newsAgent: 'Releaser', newsAgentId: 'a1' })])[0]!.body).toBe(
      'Releaser: 1 novedad',
    );
  });

  it('counts news of several agents without names, and a tap opens Equipo', () => {
    const [r] = planDaily(at('2026-11-25T08:00:00Z'), [cand({ waiting: 0, news: 5 })]);
    expect(r).toMatchObject({ body: '5 novedades', data: { route: '/' } });
  });

  it('sums news across organisations', () => {
    const both = planDaily(at('2026-11-25T08:00:00Z'), [
      cand({ orgId: 'o1', waiting: 2, news: 1 }),
      cand({ orgId: 'o2', orgName: 'Zoo', waiting: 0, news: 3, newsAgent: 'Redes', newsAgentId: 'a2' }),
    ]);
    expect(both[0]).toMatchObject({ body: '2 decisiones te esperan en 2 organizaciones · 4 novedades', data: { route: '/decisiones' } });
    const newsOnly = planDaily(at('2026-11-25T08:00:00Z'), [cand({ orgId: 'o1', waiting: 0, news: 1 }), cand({ orgId: 'o2', waiting: 0, news: 3 })]);
    expect(newsOnly[0]).toMatchObject({ body: '4 novedades en 2 organizaciones', data: { kind: 'daily', route: '/' } });
  });

  it('plans per person, each by their own clock', () => {
    const rows = planDaily(at('2026-11-25T08:00:00Z'), [cand({ userId: 'u1' }), cand({ userId: 'u2', timeZone: 'America/New_York' })]);
    expect(rows.map((r) => r.userId)).toEqual(['u1']);
  });

  it('falls back to Madrid for an invalid time zone', () => {
    expect(planDaily(at('2026-11-25T08:00:00Z'), [cand({ timeZone: 'Not/AZone' })])).toHaveLength(1);
    expect(planDaily(at('2026-11-25T07:00:00Z'), [cand({ timeZone: 'Not/AZone' })])).toEqual([]);
  });
});

// Wiring ------------------------------------------------------------------------

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const quiet = (level: 'warn' | 'error') => vi.spyOn(console, level).mockImplementation(() => {});
const logged = (spy: ReturnType<typeof quiet>) => spy.mock.calls.map((args) => args.map(String).join(' ')).join('\n');

/**
 * A Supabase client for the stores' writes: every chain answers `{ data, error }`,
 * `single` answers `row`, and each update's values are kept.
 */
function writes(opts: { row?: unknown; rpc?: unknown; error?: unknown } = {}) {
  const updates: Record<string, unknown>[] = [];
  const answer = (data: unknown) => Promise.resolve({ data, error: opts.error ?? null });
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'is']) chain[m] = () => chain;
  chain.update = (values: Record<string, unknown>) => {
    updates.push(values);
    return chain;
  };
  chain.single = () => answer(opts.row ?? null);
  chain.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => answer(null).then(ok, ko);
  const client = { from: () => chain, rpc: () => answer(opts.rpc ?? 0) } as unknown as SupabaseClient;
  return { client, updates };
}

describe('drainOutbox, one row at a time', () => {
  it('logs a store failure on one row with its id but not its text, counts it retried, and drains the next', async () => {
    const error = quiet('error');
    const m = memory([row({ id: 'r1', title: 'Ana', body: 'Secreto' }), row({ id: 'r2' })], { u1: [phone('a')] });
    m.store.finish = async (id, outcome) => {
      if (id === 'r1') throw { message: 'connection reset', details: 'Secreto' };
      m.closed[id] = outcome;
    };
    expect(await drainOutbox(m.store, scripted({ a: 'delivered' }))).toEqual({ sent: 1, skipped: 0, retried: 1 });
    expect(m.closed).toEqual({ r2: 'sent' });
    // Counted, so a row the store keeps failing on still reaches MAX_ATTEMPTS.
    expect(m.retried.r1).toBe('connection reset');
    expect(logged(error)).toContain('r1');
    expect(logged(error)).toContain('connection reset');
    expect(logged(error)).not.toContain('Secreto');
  });
});

describe('drainOutbox, when the store fails', () => {
  it('closes a delivered row before forgetting dead tokens, and a failing forget does not undo the delivery', async () => {
    const error = quiet('error');
    const m = memory([row()], { u1: [phone('dead-token-xyz'), phone('ok')] });
    const order: string[] = [];
    const finish = m.store.finish;
    m.store.finish = async (id, outcome) => {
      order.push(`finish ${outcome}`);
      await finish(id, outcome);
    };
    m.store.forgetToken = async () => {
      order.push('forget');
      throw new Error('delete failed');
    };
    expect(await drainOutbox(m.store, scripted({ 'dead-token-xyz': 'dead', ok: 'delivered' }))).toEqual({ sent: 1, skipped: 0, retried: 0 });
    expect(order).toEqual(['finish sent', 'forget']);
    expect(m.closed).toEqual({ r1: 'sent' });
    expect(m.retried).toEqual({});
    expect(logged(error)).toContain('delete failed');
    expect(logged(error)).not.toContain('dead-token-xyz');
  });

  it('closes a row that already failed MAX_ATTEMPTS times without sending it again', async () => {
    const m = memory([row({ attempts: MAX_ATTEMPTS })], { u1: [phone('a')] });
    const t = scripted({ a: 'delivered' });
    expect(await drainOutbox(m.store, t)).toEqual({ sent: 0, skipped: 1, retried: 0 });
    expect(m.closed).toEqual({ r1: 'gave_up' });
    expect(t.sent).toEqual([]);
  });

  it('carries on when even counting the retry fails', async () => {
    const error = quiet('error');
    const m = memory([row({ id: 'r1' }), row({ id: 'r2' })], { u1: [phone('a')] });
    m.store.finish = async (id, outcome) => {
      if (id === 'r1') throw new Error('finish failed');
      m.closed[id] = outcome;
    };
    m.store.retryLater = async () => {
      throw new Error('retry failed');
    };
    expect(await drainOutbox(m.store, scripted({ a: 'delivered' }))).toEqual({ sent: 1, skipped: 0, retried: 1 });
    expect(m.closed).toEqual({ r2: 'sent' });
    expect(logged(error)).toContain('retry failed');
  });
});

describe('supabaseOutboxStore.retryLater', () => {
  it('counts the attempt and keeps the row claimed from now, so claim_pushes waits its two minutes before a retry', async () => {
    const db = writes({ row: { attempts: 2 } });
    const before = Date.now();
    await supabaseOutboxStore(db.client).retryLater('r1', 'APNs 503');
    expect(db.updates).toHaveLength(1);
    const [u] = db.updates;
    expect(u).toMatchObject({ attempts: 3, last_error: 'APNs 503' });
    expect(typeof u!.claimed_at).toBe('string');
    expect(Date.parse(u!.claimed_at as string)).toBeGreaterThanOrEqual(before);
  });
});

describe('pushFromEnv', () => {
  const p8 = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  const apnsKey = JSON.stringify({ teamId: '8HWS4483VD', keyId: 'ABC123DEFG', privateKey: p8 });
  const iphone: Device = { token: 'i', platform: 'ios', apnsEnvironment: 'production', bundleId: 'ai.ghostaff.app', clears: true };
  const push: Push = { title: 'Ana', body: 'Te ha contestado', data: {}, collapseId: null };

  it('is off with neither variable, and says so', () => {
    const warn = quiet('warn');
    expect(pushFromEnv({})).toBeNull();
    expect(JSON.parse(logged(warn))).toEqual({ severity: 'WARNING', message: 'engine.config.push.off', reason: 'push off: no APNS_AUTH_KEY and no FIREBASE_PROJECT' });
  });

  it('keeps Android on when APNS_AUTH_KEY is malformed, and says iOS is off', async () => {
    const warn = quiet('warn');
    const transport = pushFromEnv({ APNS_AUTH_KEY: '{not json', FIREBASE_PROJECT: 'ghostaff-beta' });
    expect(transport).not.toBeNull();
    // No APNs transport: an iPhone's push waits for the config instead of going out.
    expect(await transport!.send(iphone, push)).toBe('retry');
    expect(logged(warn)).toContain('APNS_AUTH_KEY');
    expect(logged(warn)).not.toContain('PRIVATE KEY');
  });

  it('is off with only a malformed APNS_AUTH_KEY', () => {
    quiet('warn');
    expect(pushFromEnv({ APNS_AUTH_KEY: JSON.stringify({ teamId: 'x' }) })).toBeNull();
  });

  it('sends to iPhones only, with a valid APNS_AUTH_KEY and no FIREBASE_PROJECT', async () => {
    const warn = quiet('warn');
    const transport = pushFromEnv({ APNS_AUTH_KEY: apnsKey });
    expect(transport).not.toBeNull();
    expect(await transport!.send(phone('a'), push)).toBe('retry');
    expect(logged(warn)).toContain('FIREBASE_PROJECT');
    expect(logged(warn)).not.toContain('PRIVATE KEY');
  });
});

describe('pushTick', () => {
  const due: Candidate = { userId: 'u1', timeZone: 'Europe/Madrid', dailyHour: 9, orgId: 'o1', orgName: 'Órdago', waiting: 2, news: 0, newsAgent: null, newsAgentId: null };
  const nineInMadrid = new Date('2026-11-25T08:00:00Z');

  it('is off without a transport, and leaves the outbox alone', async () => {
    const m = memory([row()], { u1: [phone('a')] });
    const claim = vi.spyOn(m.store, 'claim');
    const candidates = vi.spyOn(m.store, 'dailyCandidates');
    expect(await pushTick(m.store, null, nineInMadrid)).toBe('off');
    expect(claim).not.toHaveBeenCalled();
    expect(candidates).not.toHaveBeenCalled();
  });

  it('queues the daily ones that are due, then drains', async () => {
    const m = memory([row()], { u1: [phone('a')] });
    const order: string[] = [];
    m.store.dailyCandidates = async () => [due];
    const queue = m.store.queueDaily;
    m.store.queueDaily = async (rows) => {
      order.push('queue');
      await queue(rows);
    };
    const claim = m.store.claim;
    m.store.claim = async (max) => {
      order.push('claim');
      return claim(max);
    };
    expect(await pushTick(m.store, scripted({ a: 'delivered' }), nineInMadrid)).toEqual({ sent: 1, skipped: 0, retried: 0 });
    expect(order).toEqual(['queue', 'claim']);
    expect(m.queued.map((r) => [r.userId, r.localDay])).toEqual([['u1', '2026-11-25']]);
  });

  it('queues the decisions due within a day before it drains', async () => {
    const m = memory([row()], { u1: [phone('a')] });
    const order: string[] = [];
    m.store.queueDue = async () => {
      order.push('due');
      return 1;
    };
    const claim = m.store.claim;
    m.store.claim = async (max) => {
      order.push('claim');
      return claim(max);
    };
    await pushTick(m.store, scripted({ a: 'delivered' }), nineInMadrid);
    expect(order).toEqual(['due', 'claim']);
  });

  it('logs a failing due query and still drains', async () => {
    const error = quiet('error');
    const m = memory([row()], { u1: [phone('a')] });
    m.store.queueDue = async () => {
      throw new Error('due timeout');
    };
    expect(await pushTick(m.store, scripted({ a: 'delivered' }), nineInMadrid)).toEqual({ sent: 1, skipped: 0, retried: 0 });
    expect(logged(error)).toContain('due timeout');
  });

  it('logs a failing daily query and still drains', async () => {
    const error = quiet('error');
    const m = memory([row()], { u1: [phone('a')] });
    m.store.dailyCandidates = async () => {
      throw new Error('statement timeout');
    };
    expect(await pushTick(m.store, scripted({ a: 'delivered' }), nineInMadrid)).toEqual({ sent: 1, skipped: 0, retried: 0 });
    expect(logged(error)).toContain('statement timeout');
  });

  it('logs a failing drain and still returns', async () => {
    const error = quiet('error');
    const m = memory([], {});
    m.store.claim = async () => {
      throw new Error('connection refused');
    };
    expect(await pushTick(m.store, scripted({}), nineInMadrid)).toEqual({ sent: 0, skipped: 0, retried: 0 });
    expect(logged(error)).toContain('connection refused');
  });
});

describe('drainSoon', () => {
  it('drains once, 500 ms after the first of a burst of writes', async () => {
    vi.useFakeTimers();
    const m = memory([], {});
    const claim = vi.spyOn(m.store, 'claim');
    const soon = drainSoon(m.store, scripted({}));
    soon.poke();
    await vi.advanceTimersByTimeAsync(300);
    soon.poke();
    soon.poke();
    await vi.advanceTimersByTimeAsync(199);
    expect(claim).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(claim).toHaveBeenCalledTimes(1);
    soon.poke();
    await vi.advanceTimersByTimeAsync(500);
    expect(claim).toHaveBeenCalledTimes(2);
  });

  it('never throws into the caller: a failing drain is logged', async () => {
    vi.useFakeTimers();
    const error = quiet('error');
    const m = memory([], {});
    m.store.claim = async () => {
      throw new Error('connection refused');
    };
    const soon = drainSoon(m.store, scripted({}));
    expect(() => soon.poke()).not.toThrow();
    await vi.advanceTimersByTimeAsync(500);
    expect(logged(error)).toContain('connection refused');
  });

  it('settle drains a pending poke at once and waits for it', async () => {
    vi.useFakeTimers();
    const m = memory([row()], { u1: [phone('a')] });
    const soon = drainSoon(m.store, scripted({ a: 'delivered' }));
    soon.poke();
    await soon.settle();
    expect(m.closed).toEqual({ r1: 'sent' });
    // The timer went with it: no second drain later.
    const claim = vi.spyOn(m.store, 'claim');
    await vi.advanceTimersByTimeAsync(500);
    expect(claim).not.toHaveBeenCalled();
  });

  it('settle waits for a drain already running', async () => {
    vi.useFakeTimers();
    const m = memory([row()], { u1: [phone('a')] });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const claim = m.store.claim;
    m.store.claim = async (max) => {
      await gate;
      return claim(max);
    };
    const soon = drainSoon(m.store, scripted({ a: 'delivered' }));
    soon.poke();
    await vi.advanceTimersByTimeAsync(500);
    let settled = false;
    const settling = soon.settle().then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    release();
    await settling;
    expect(m.closed).toEqual({ r1: 'sent' });
  });

  it('settle swallows a failing drain', async () => {
    const error = quiet('error');
    const m = memory([], {});
    m.store.claim = async () => {
      throw new Error('connection refused');
    };
    const soon = drainSoon(m.store, scripted({}));
    soon.poke();
    await expect(soon.settle()).resolves.toBeUndefined();
    expect(logged(error)).toContain('connection refused');
  });

  it('a poke after its request answered falls back to the timer', async () => {
    vi.useFakeTimers();
    const m = memory([], {});
    const claim = vi.spyOn(m.store, 'claim');
    const soon = drainSoon(m.store, scripted({}));
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    let poked!: Promise<void>;
    // Work the request started and left running: it writes after the answer.
    await soon.request(async () => {
      poked = gate.then(() => soon.poke());
    });
    open();
    await poked;
    expect(claim).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(claim).toHaveBeenCalledTimes(1);
  });
});

describe('a request that writes an agent message', () => {
  const appWith = (pushes: ReturnType<typeof drainSoon>, tick: () => Promise<unknown>, userFromToken: (token: string) => Promise<string | null> = async () => null) =>
    createApp({
      store: {} as never,
      vault: {} as never,
      checks: {} as never,
      userFromToken,
      chat: {} as never,
      accounts: { publicUrl: 'https://engine' } as never,
      actions: {} as never,
      cron: { callerFromToken: async () => 'scheduler@p', audience: 'https://engine', callers: ['scheduler@p'], tick },
      pushes,
    });
  const cron = { method: 'POST', headers: { Authorization: 'Bearer google-id' } };

  it('sends what waits when the app asks, after a chat is read; only someone signed in may ask', async () => {
    const m = memory([row({ kind: 'clear' })], { u1: [phone('a')] });
    const app = appWith(drainSoon(m.store, scripted({ a: 'delivered' })), async () => ({}), async (token) => (token === 'ana' ? 'u1' : null));
    const ask = (token: string) => app.request('/pushes', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    expect((await ask('nobody')).status).toBe(401);
    expect(m.closed).toEqual({});
    expect((await ask('ana')).status).toBe(200);
    expect(m.closed).toEqual({ r1: 'sent' });
  });

  it('answers only once its pushes are sent: Cloud Run gives no CPU after the answer', async () => {
    const m = memory([row()], { u1: [phone('a')] });
    const pushes = drainSoon(m.store, scripted({ a: 'delivered' }));
    const app = appWith(pushes, async () => {
      pushes.poke();
      return {};
    });
    const res = await app.request('/cron', cron);
    expect(res.status).toBe(200);
    expect(m.closed).toEqual({ r1: 'sent' });
  });

  it('a request that wrote nothing does not drain, even with a drain pending', async () => {
    vi.useFakeTimers();
    const m = memory([row()], { u1: [phone('a')] });
    const claim = vi.spyOn(m.store, 'claim');
    const pushes = drainSoon(m.store, scripted({ a: 'delivered' }));
    pushes.poke();
    const res = await appWith(pushes, async () => ({})).request('/health');
    expect(res.status).toBe(200);
    expect(claim).not.toHaveBeenCalled();
  });

  it('waits for its pushes at most 3 s, and leaves the drain running', async () => {
    vi.useFakeTimers();
    const m = memory([row()], { u1: [phone('a')] });
    const claim = m.store.claim;
    // A stalled provider: the drain takes a minute.
    m.store.claim = async (max) => {
      await new Promise((r) => setTimeout(r, 60_000));
      return claim(max);
    };
    const pushes = drainSoon(m.store, scripted({ a: 'delivered' }));
    let answered = false;
    const answer = Promise.resolve(
      appWith(pushes, async () => {
        pushes.poke();
        return {};
      }).request('/cron', cron),
    ).then((res) => {
      answered = true;
      return res;
    });
    await vi.advanceTimersByTimeAsync(2_999);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toBe(true);
    expect((await answer).status).toBe(200);
    expect(m.closed).toEqual({});
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.closed).toEqual({ r1: 'sent' });
  });

  it('answers even when the drain fails', async () => {
    const error = quiet('error');
    const m = memory([], {});
    m.store.claim = async () => {
      throw new Error('connection refused');
    };
    const pushes = drainSoon(m.store, scripted({}));
    const res = await appWith(pushes, async () => {
      pushes.poke();
      return {};
    }).request('/cron', cron);
    expect(res.status).toBe(200);
    expect(logged(error)).toContain('connection refused');
  });
});

describe('the stores call afterAgentWrite', () => {
  it('after a reply reaches a final state, and not while it is being written', async () => {
    const after = vi.fn();
    const store = supabaseChatStore(writes().client, { afterAgentWrite: after });
    await store.updateReply('m1', { text: 'Hola', state: 'working' });
    await store.updateReply('m1', { steps: [step('Leyendo')] });
    expect(after).not.toHaveBeenCalled();
    await store.updateReply('m1', { text: 'Hola', state: 'done' });
    await store.updateReply('m2', { text: 'No he podido', state: 'failed' });
    expect(after).toHaveBeenCalledTimes(2);
  });

  it('not when the write failed', async () => {
    const after = vi.fn();
    const store = supabaseChatStore(writes({ error: { message: 'boom' } }).client, { afterAgentWrite: after });
    await expect(store.updateReply('m1', { text: 'Hola', state: 'done' })).rejects.toBeTruthy();
    expect(after).not.toHaveBeenCalled();
  });

  it('after an agent posts in its chat', async () => {
    const after = vi.fn();
    const jobs = supabaseJobStore(writes({ rpc: 'm1' }).client, { afterAgentWrite: after });
    const agent = { id: 'a1', orgId: 'o1', name: 'Ana', ghost: null, department: 'ventas', runner: 'ghostaff' } as never;
    await jobs.postToAgentChat(agent, 'Te he dejado 2 decisiones');
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('is optional', async () => {
    await expect(supabaseChatStore(writes().client).updateReply('m1', { state: 'done' })).resolves.toBeUndefined();
  });
});

describe('a person’s message in General', () => {
  const GENERAL = '30000000-0000-0000-0000-000000000001';
  const AGENT_CHAT = '30000000-0000-0000-0000-000000000009';
  const MISSING = '30000000-0000-0000-0000-000000000404';
  const ORG = '10000000-0000-0000-0000-000000000001';
  const AGENT = '20000000-0000-0000-0000-000000000001';
  const agent = { id: AGENT, orgId: ORG, name: 'Secretaría', ghost: 'secretaria', department: 'direccion' };
  const threads: ChatThreadHead[] = [
    { id: GENERAL, orgId: ORG, agentId: null, title: 'General' },
    { id: AGENT_CHAT, orgId: ORG, agentId: AGENT, title: 'Secretaría' },
  ];
  /** Ana writes, Carla only reads; the trigger already queued Bea's push. No tick ever runs. */
  const setup = (agentsRead: Promise<unknown> = Promise.resolve()) => {
    const m = memory([row({ userId: 'bea' })], { bea: [phone('b')] });
    const claim = vi.spyOn(m.store, 'claim');
    const pushes = drainSoon(m.store, scripted({ b: 'delivered' }));
    const chat = {
      thread: async (id: string) => threads.find((t) => t.id === id) ?? null,
      threadLevelFor: async (_t: string, u: string) => ({ ana: 'talk', carla: 'read' })[u] ?? 'none',
      levelFor: async () => 'talk',
      agent: async () => agent,
      agentChat: async () => AGENT_CHAT,
      org: async () => ({ name: 'Panadería', kind: 'company', previewConnectors: [] }),
      orgAgents: async () => {
        await agentsRead;
        return [agent];
      },
      memberNames: async () => ['Ana', 'Bea'],
      // Answered already: no agent has anything to write.
      recentMessages: async () => [
        { id: 'm1', threadId: GENERAL, authorKind: 'agent', authorUserId: null, authorAgentId: AGENT, authorName: 'Secretaría', parts: [{ type: 'text', text: 'Hecho' }], state: 'done', steps: [], createdAt: '2026-12-24T09:00:00Z' },
      ],
      touchThread: async () => {},
    } as unknown as ChatStore;
    const voice = {
      putAudio: async () => {},
      addVoiceNote: async (n: { id: string; threadId: string; userId: string }) => ({ id: n.id, threadId: n.threadId, authorUserId: n.userId, parts: [] }),
    } as unknown as VoiceNoteStore;
    const app = createApp({
      store: {} as never,
      vault: {} as never,
      checks: {} as never,
      userFromToken: async (t) => t,
      chat: { chat, afterPersonWrite: pushes.poke, flushMs: 0, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
      accounts: { publicUrl: 'https://engine' } as never,
      actions: {} as never,
      voice,
      transcriber: { transcribe: async () => '' },
      pushes,
    });
    const reply = (thread: string, user = 'ana') => app.request(`/threads/${thread}/reply`, { method: 'POST', headers: { Authorization: `Bearer ${user}` } });
    const speak = (path: string, user = 'ana') =>
      app.request(`${path}/voice-notes?durationMs=4200`, { method: 'POST', headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'audio/mp4' }, body: new Uint8Array([1, 2, 3]) });
    return { m, claim, reply, speak };
  };

  it('is sent without a tick when it mentions nobody', async () => {
    const { m, reply } = setup();
    const res = await reply(GENERAL);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ replied: false });
    expect(m.closed).toEqual({ r1: 'sent' });
  });

  it('is sent while the agents it calls on are still at work', async () => {
    vi.useFakeTimers();
    let done!: () => void;
    const { m, reply } = setup(new Promise<void>((r) => (done = r)));
    const answer = Promise.resolve(reply(GENERAL));
    await vi.advanceTimersByTimeAsync(500);
    expect(m.closed).toEqual({ r1: 'sent' });
    done();
    expect((await answer).status).toBe(200);
  });

  it('is sent without a tick when it is a voice note', async () => {
    const { m, speak } = setup();
    expect((await speak(`/threads/${GENERAL}`)).status).toBe(201);
    expect(m.closed).toEqual({ r1: 'sent' });
  });

  it('drains nothing for words or a voice note in an agent’s own chat', async () => {
    vi.useFakeTimers();
    const { claim, reply, speak } = setup();
    expect((await reply(AGENT_CHAT)).status).toBe(200);
    expect((await speak(`/threads/${AGENT_CHAT}`)).status).toBe(201);
    expect((await speak(`/agents/${AGENT}`)).status).toBe(201);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(claim).not.toHaveBeenCalled();
  });

  it('drains nothing for someone who may not write there', async () => {
    vi.useFakeTimers();
    const { claim, reply, speak } = setup();
    expect((await reply(GENERAL, 'carla')).status).toBe(403);
    expect((await reply(GENERAL, 'nadie')).status).toBe(403);
    expect((await reply(MISSING)).status).toBe(404);
    expect((await speak(`/threads/${GENERAL}`, 'carla')).status).toBe(403);
    expect((await speak(`/threads/${GENERAL}`, 'nadie')).status).toBe(404);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(claim).not.toHaveBeenCalled();
  });
});
