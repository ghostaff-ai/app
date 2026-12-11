// Trade Republic as a connection (brokers.ts) and its tools (tradeRepublicTools.ts): the routes through createApp with
// an in-memory store and vault, and Trade Republic itself faked at its client's seam (the client against a fake
// fetch and socket is tradeRepublic.test.ts). The fake store keeps the same conditions as the real one, which
// brokers.db.test.ts holds against Postgres. Two app instances share the store and the vault, as Cloud Run's do.

import { describe, expect, it, vi } from 'vitest';
import { disconnectAccount } from '../src/accounts';
import { createApp } from '../src/app';
import { type ConnectionSecretOrphan, secretNameOf } from '../src/connectionSecretOrphans';
import { type Broker, type BrokerDeps, type BrokerRecord, type BrokerStore, type PendingLogin, sweepPendingLogins, type TrApi } from '../src/brokers';
import { FinanceCache } from '../src/finance';
import type { Notice } from '../src/notify';
import { type TrCookies, type TrPosition, TrSessionGone, type TrTransaction } from '../src/tradeRepublic';
import { tradeRepublicTools } from '../src/tradeRepublicTools';
import { NO_TOOLS, restrictTo, TOOL_OUTPUT_LIMIT } from '../src/tools';
import { loginSecretName, MemoryVault, pendingLoginSecretName } from '../src/vault';

const ORG = '10000000-0000-0000-0000-000000000001';
const OTHER_ORG = '10000000-0000-0000-0000-000000000002';
const NOW = new Date('2026-12-11T10:00:00Z');
const MINUTE = 60_000;
const PHONE = '+34600000000';
const PIN = '8642';

const SESSION: TrCookies = { tr_session: 'sess-1', tr_refresh: 'ref-1', tr_claims: 'claims-1', '@deviceId': 'device-1', '@sessionAt': String(NOW.getTime()) };

const POSITIONS: TrPosition[] = [
  { isin: 'XX0000000001', name: 'Ejemplo World ETF', kind: 'stock', shares: 12.5, averagePrice: 80.5, price: 100, value: 1250, currency: 'EUR' },
  { isin: 'XX0000000002', name: 'XX0000000002', kind: 'stock', shares: 3, averagePrice: 150, price: null, value: null, currency: 'EUR' },
  { isin: 'XX0000000009', name: 'Moneda Inventada', kind: 'crypto', shares: 0.0125, averagePrice: 30000, price: 40000, value: 500, currency: 'EUR' },
];

const TRANSACTIONS: TrTransaction[] = [
  { id: 'tx-4', date: '2026-12-09', title: 'Ejemplo World ETF', subtitle: 'Plan de inversión ejecutado', amount: -100, currency: 'EUR', status: 'EXECUTED', eventType: 'SAVINGS_PLAN_EXECUTED' },
  { id: 'tx-3', date: '2026-12-01', title: 'Juan Ejemplo', subtitle: null, amount: 500, currency: 'EUR', status: 'EXECUTED', eventType: 'INCOMING_TRANSFER' },
  { id: 'tx-2', date: '2026-11-20', title: 'Ficticia Holdings', subtitle: 'Orden de compra', amount: -60, currency: 'EUR', status: 'CANCELED', eventType: 'TRADE_INVOICE' },
  { id: 'tx-1', date: '2026-11-15', title: 'Intereses', subtitle: null, amount: 2.5, currency: 'EUR', status: 'EXECUTED', eventType: 'CREDIT' },
];

type PollAnswer = 'waiting' | 'expired' | { cookies: TrCookies } | Error;
/** What one check of the login answers, or a function that does something meanwhile first. */
type Poll = PollAnswer | (() => Promise<PollAnswer>);

interface Setup {
  preview?: boolean;
  broker?: Broker | null;
  secret?: { phone: string; pin: string; deviceId: string; cookies: TrCookies } | null;
  polls?: Poll[];
  startFails?: boolean;
  saveFails?: boolean;
  /** What `fresh` does: keep the cookies, refresh them, or find the session gone. */
  fresh?: 'same' | 'refreshed' | 'gone' | Error;
  /** Runs inside `fresh`, before it answers: something else happening meanwhile. */
  whileFresh?: () => Promise<void>;
  portfolio?: TrPosition[] | Error;
  transactions?: TrTransaction[];
  owners?: string[];
}

const CONNECTED: Broker = { id: 'b1', status: 'ok', version: '2026-12-11T09:00:00.000Z', connectedBy: 'ana', orgName: 'Jaime' };

function setup(opts: Setup = {}) {
  const clock = { now: NOW.getTime() };
  const vault = new MemoryVault();
  if (opts.secret) vault.secrets.set(loginSecretName(ORG, 'traderepublic'), { value: JSON.stringify(opts.secret), labels: {} });
  let broker: Broker | null = opts.broker === undefined ? null : opts.broker;
  const saved: BrokerRecord[] = [];
  const statuses: { id: string; version: string; status: string }[] = [];
  const removed: string[] = [];
  const notices: Notice[] = [];
  const calls: string[] = [];
  const puts: string[] = [];
  const starts: { phone: string; pin: string; deviceId: string }[] = [];
  const polls: Poll[] = [...(opts.polls ?? [])];
  const pendings = new Map<string, PendingLogin & { checkingUntil: string | null }>();
  /** The secrets queued, and whether the vault had each already when it was queued. */
  const queued: { o: ConnectionSecretOrphan; written: boolean }[] = [];
  const flags = { preview: opts.preview ?? true };
  const tr: TrApi = {
    async startLogin(p) {
      calls.push('startLogin');
      starts.push(p);
      if (opts.startFails) throw new Error('Trade Republic login failed: 400');
      return { processId: `proc-${starts.length}`, cookies: { AWSALB: 'lb', '@deviceId': p.deviceId } };
    },
    async pollLogin(processId, cookies) {
      calls.push(`pollLogin ${processId} ${cookies.AWSALB ?? ''}`);
      const next = polls.shift() ?? 'waiting';
      const answer = typeof next === 'function' ? await next() : next;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    async fresh(cookies) {
      calls.push('fresh');
      await opts.whileFresh?.();
      const f = opts.fresh ?? 'same';
      if (f instanceof Error) throw f;
      if (f === 'gone') throw new TrSessionGone();
      if (f === 'refreshed') return { ...cookies, tr_session: 'sess-2', '@sessionAt': String(clock.now) };
      return cookies;
    },
    async portfolio(cookies) {
      calls.push(`portfolio ${cookies.tr_session}`);
      if (opts.portfolio instanceof Error) throw opts.portfolio;
      return opts.portfolio ?? POSITIONS;
    },
    async cash(cookies) {
      calls.push(`cash ${cookies.tr_session}`);
      return [{ amount: 1234.56, currency: 'EUR' }];
    },
    async transactions(cookies, since) {
      calls.push(`transactions ${since}`);
      return (opts.transactions ?? TRANSACTIONS).filter((t) => t.date >= since);
    },
  };
  // Held to what supabaseBrokerStore does (brokers.db.test.ts).
  const store: BrokerStore = {
    membership: async (_org, user) => (user === 'ana' || user === 'carla' ? { role: 'owner', displayName: user === 'ana' ? 'Ana' : 'Carla' } : user === 'bea' ? { role: 'member', displayName: 'Bea' } : null),
    inPreview: async () => flags.preview,
    broker: async (orgId) => (orgId === ORG ? broker : null),
    saveBroker: async (r) => {
      if (opts.saveFails) throw new Error('the database is down');
      saved.push(r);
      broker = { id: broker?.id ?? 'b1', status: 'ok', version: r.at, connectedBy: r.connectedBy, orgName: 'Jaime' };
      return broker.id;
    },
    setBrokerStatus: async (_org, id, version, status) => {
      statuses.push({ id, version, status });
      if (!broker || broker.id !== id || broker.version !== version) return false;
      broker = { ...broker, status };
      return true;
    },
    removeBroker: async (orgId) => {
      removed.push(orgId);
      broker = null;
    },
    owners: async () => opts.owners ?? ['ana', 'carla'],
    async startPending(p) {
      const replaced = [...pendings.values()].filter((q) => q.orgId === p.orgId).map((q) => q.id);
      for (const id of replaced) pendings.delete(id);
      pendings.set(p.id, { id: p.id, orgId: p.orgId, userId: p.userId, createdAt: p.at, checkingUntil: null });
      return replaced;
    },
    async pending(id) {
      const p = pendings.get(id);
      return p ? { id: p.id, orgId: p.orgId, userId: p.userId, createdAt: p.createdAt } : null;
    },
    async holdPending(id, now, until) {
      const p = pendings.get(id);
      if (!p || (p.checkingUntil !== null && p.checkingUntil >= now)) return false;
      p.checkingUntil = until;
      return true;
    },
    async releasePending(id) {
      const p = pendings.get(id);
      if (p) p.checkingUntil = null;
    },
    takePending: async (id) => pendings.delete(id),
    async dropPendings(orgId) {
      const ids = [...pendings.values()].filter((q) => q.orgId === orgId).map((q) => q.id);
      for (const id of ids) pendings.delete(id);
      return ids;
    },
    stalePendings: async (before) => [...pendings.values()].filter((q) => q.createdAt < before).map((q) => ({ id: q.id, orgId: q.orgId })),
  };
  const put = vault.put.bind(vault);
  vault.put = async (name, value, labels) => {
    puts.push(name);
    return put(name, value, labels);
  };
  const noticeOutbox = {
    async queueNotice(n: Notice) {
      if (notices.some((x) => x.userId === n.userId && x.key === n.key)) return false;
      notices.push(n);
      return true;
    },
  };
  /** One engine instance: its own cache, the shared store, vault and Trade Republic. */
  const instance = (): BrokerDeps => ({
    store,
    vault,
    tr,
    notices: noticeOutbox,
    cache: new FinanceCache(),
    secrets: { queue: async (o) => void queued.push({ o, written: vault.secrets.has(secretNameOf(o)) }) },
    now: () => new Date(clock.now),
    newDeviceId: () => 'device-new',
  });
  const callOn = (deps: BrokerDeps) => {
    const app = createApp({
      store: {} as never,
      vault,
      checks: {} as never,
      userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
      chat: { chat: {} as never, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
      accounts: {} as never,
      actions: {} as never,
      brokers: deps,
    });
    return async (user: string, method: string, path: string, body?: unknown) => {
      const res = await app.request(path, { method, headers: { Authorization: `Bearer token-${user}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
    };
  };
  const deps = instance();
  const other = instance();
  const stored = () => {
    const raw = vault.secrets.get(loginSecretName(ORG, 'traderepublic'))?.value;
    return raw ? (JSON.parse(raw) as { phone: string; pin: string; deviceId: string; cookies: TrCookies }) : null;
  };
  /** The vault's secrets of logins in progress. */
  const pendingSecrets = () => [...vault.secrets.keys()].filter((k) => k.includes('-login-pending-'));
  return {
    deps,
    other,
    call: callOn(deps),
    /** The same routes on a second engine instance. */
    callOther: callOn(other),
    store,
    vault,
    saved,
    statuses,
    removed,
    notices,
    calls,
    puts,
    starts,
    polls,
    pendings,
    clock,
    stored,
    pendingSecrets,
    queued,
    flags,
    broker: () => broker,
  };
}

const START = '/connections/logins/traderepublic';
const CONFIRM = '/connections/logins/traderepublic/confirm';
const RELOGIN = '/connections/logins/traderepublic/relogin';
const STORED = { phone: PHONE, pin: PIN, deviceId: 'device-1', cookies: SESSION };
const run = async (s: ReturnType<typeof setup>, name: string, input: unknown = {}) => (await tradeRepublicTools(s.deps, ORG)).run(name, input);
const GONE = 'Trade Republic pide aprobar el acceso otra vez: en Conexiones, «Volver a conectar» y apruébalo en su app.';

describe('connecting Trade Republic', () => {
  it('is for owners of an organisation in its preview only', async () => {
    const out = setup({ preview: false });
    expect(await out.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).toMatchObject({ status: 403, json: { error: 'not_in_preview' } });
    expect(await out.call('ana', 'POST', RELOGIN, { orgId: ORG })).toMatchObject({ status: 403, json: { error: 'not_in_preview' } });
    const s = setup();
    expect(await s.call('bea', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).toMatchObject({ status: 403, json: { error: 'not_owner' } });
    expect(await s.call('ana', 'POST', START, { orgId: 'nope', phone: PHONE, pin: PIN })).toMatchObject({ status: 400 });
    expect(await s.call('ana', 'POST', '/connections/logins/banco', { orgId: ORG, phone: PHONE, pin: PIN })).toMatchObject({ status: 404, json: { error: 'not_found' } });
    expect(out.calls).toEqual([]);
    expect(s.calls).toEqual([]);
  });

  it('refuses a body too big to be one before reading it, on every login route', async () => {
    const s = setup();
    const pad = 'x'.repeat(17 * 1024);
    for (const path of [START, CONFIRM, RELOGIN]) {
      expect(await s.call('ana', 'POST', path, { orgId: ORG, phone: PHONE, pin: PIN, pad })).toMatchObject({ status: 413, json: { error: 'too_big' } });
    }
    expect(s.calls).toEqual([]);
  });

  it('refuses a phone or a PIN that cannot be one, before asking Trade Republic', async () => {
    const s = setup();
    expect(await s.call('ana', 'POST', START, { orgId: ORG, phone: '600000000', pin: PIN })).toMatchObject({ status: 400, json: { error: 'bad_phone' } });
    expect(await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: '12a4' })).toMatchObject({ status: 400, json: { error: 'bad_pin' } });
    expect(s.calls).toEqual([]);
  });

  it('start then confirm keeps phone, PIN, device and cookies in the vault, and only the row’s words in the database', async () => {
    const s = setup({ polls: ['waiting', { cookies: SESSION }] });
    const started = await s.call('ana', 'POST', START, { orgId: ORG, phone: '+34 600 00 00 00', pin: PIN });
    expect(started.status).toBe(200);
    const pendingId = started.json.pendingId as string;
    expect(pendingId).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(Object.keys(started.json)).toEqual(['pendingId']);
    expect(s.starts).toEqual([{ phone: PHONE, pin: PIN, deviceId: 'device-new' }]);
    // The login in progress: who, which organisation and when in the database; its secret half in the vault.
    expect([...s.pendings.values()]).toEqual([{ id: pendingId, orgId: ORG, userId: 'ana', createdAt: NOW.toISOString(), checkingUntil: null }]);
    const pendingSecret = pendingLoginSecretName(ORG, pendingId);
    expect(JSON.parse(s.vault.secrets.get(pendingSecret)!.value)).toEqual({ phone: PHONE, pin: PIN, deviceId: 'device-new', processId: 'proc-1', cookies: { AWSALB: 'lb', '@deviceId': 'device-new' } });
    expect(s.vault.secrets.get(pendingSecret)!.labels).toEqual({ org_id: ORG, provider: 'traderepublic', kind: 'login-pending' });

    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toEqual({ status: 200, json: { result: 'waiting' } });
    expect(s.stored()).toBeNull();
    expect(s.pendings.get(pendingId)?.checkingUntil).toBeNull();
    // Confirmed on another engine instance than the one it started on.
    expect(await s.callOther('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toEqual({ status: 200, json: { result: 'ok' } });
    expect(s.pendings.size).toBe(0);
    expect(s.pendingSecrets()).toEqual([]);
    // The cookies of the login itself are the ones polled with.
    expect(s.calls).toEqual(['startLogin', 'pollLogin proc-1 lb', 'pollLogin proc-1 lb']);
    expect(s.stored()).toEqual({ phone: PHONE, pin: PIN, deviceId: 'device-new', cookies: SESSION });
    expect(s.vault.secrets.get(loginSecretName(ORG, 'traderepublic'))?.labels).toEqual({ org_id: ORG, provider: 'traderepublic', kind: 'login' });
    expect(s.saved).toEqual([{ orgId: ORG, connectedBy: 'ana', connectedByName: 'Ana', at: NOW.toISOString() }]);
    // Each secret queued before it was written: one whose row never came is removed by the tick (connectionSecretOrphans.ts).
    expect(s.queued).toEqual([
      { o: { orgId: ORG, kind: 'login-pending', key: pendingId }, written: false },
      { o: { orgId: ORG, kind: 'login', key: 'traderepublic' }, written: false },
    ]);
    // Used up: the same login cannot be confirmed twice.
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toMatchObject({ status: 404, json: { error: 'not_found' } });
  });

  it('a login is confirmed only by who started it, in its organisation', async () => {
    const s = setup({ polls: [{ cookies: SESSION }] });
    const { pendingId } = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json;
    expect(await s.call('carla', 'POST', CONFIRM, { orgId: ORG, pendingId })).toMatchObject({ status: 403, json: { error: 'not_yours' } });
    expect(await s.call('bea', 'POST', CONFIRM, { orgId: ORG, pendingId })).toMatchObject({ status: 403, json: { error: 'not_owner' } });
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId: 'unknown-pending-id' })).toMatchObject({ status: 404, json: { error: 'not_found' } });
    expect(s.calls).toEqual(['startLogin']);
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toEqual({ status: 200, json: { result: 'ok' } });
  });

  it('a login waits ten minutes at most, one per organisation, and an expired one is said so', async () => {
    const s = setup({ polls: ['expired'] });
    const first = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json.pendingId;
    const second = (await s.call('carla', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json.pendingId;
    // A second start replaces the first, its secret half too.
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId: first })).toMatchObject({ status: 404 });
    expect(s.pendingSecrets()).toEqual([pendingLoginSecretName(ORG, second as string)]);
    expect(await s.call('carla', 'POST', CONFIRM, { orgId: ORG, pendingId: second })).toEqual({ status: 200, json: { result: 'expired' } });
    expect(await s.call('carla', 'POST', CONFIRM, { orgId: ORG, pendingId: second })).toMatchObject({ status: 404 });

    const third = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json.pendingId;
    s.clock.now += 10 * MINUTE + 1;
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId: third })).toEqual({ status: 200, json: { result: 'expired' } });
    expect(s.calls.filter((c) => c.startsWith('pollLogin'))).toHaveLength(1);
    expect(s.pendings.size).toBe(0);
    expect(s.pendingSecrets()).toEqual([]);
    expect(s.stored()).toBeNull();
    expect(s.saved).toEqual([]);
  });

  it('Trade Republic refusing the login or failing a check is said without its details', async () => {
    const refused = setup({ startFails: true });
    const res = await refused.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN });
    expect(res).toMatchObject({ status: 502, json: { error: 'login_failed' } });
    expect(JSON.stringify(res.json)).not.toContain(PHONE);

    const s = setup({ polls: [new Error('Trade Republic login check failed: 500'), { cookies: SESSION }] });
    const { pendingId } = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json;
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toMatchObject({ status: 502, json: { error: 'provider_unavailable' } });
    // A failed check leaves the login waiting, its hold released: the next one may succeed.
    expect(s.pendings.get(pendingId as string)?.checkingUntil).toBeNull();
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toEqual({ status: 200, json: { result: 'ok' } });
  });

  it('relogin needs no form: it uses the stored phone, PIN and device', async () => {
    const s = setup({ broker: { ...CONNECTED, status: 'failing' }, secret: STORED, polls: [{ cookies: { ...SESSION, tr_session: 'sess-new' } }] });
    const started = await s.call('carla', 'POST', RELOGIN, { orgId: ORG });
    expect(started.status).toBe(200);
    expect(s.starts).toEqual([{ phone: PHONE, pin: PIN, deviceId: 'device-1' }]);
    expect(await s.call('carla', 'POST', CONFIRM, { orgId: ORG, pendingId: started.json.pendingId })).toEqual({ status: 200, json: { result: 'ok' } });
    expect(s.stored()).toEqual({ ...STORED, cookies: { ...SESSION, tr_session: 'sess-new' } });
    expect(s.broker()).toMatchObject({ status: 'ok', version: NOW.toISOString() });

    const none = setup();
    expect(await none.call('ana', 'POST', RELOGIN, { orgId: ORG })).toMatchObject({ status: 404, json: { error: 'not_found' } });
    expect(none.calls).toEqual([]);
  });

  it('connecting again keeps the device Trade Republic already knows', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED, polls: [{ cookies: SESSION }] });
    await s.call('ana', 'POST', START, { orgId: ORG, phone: '+34611111111', pin: '9876' });
    expect(s.starts).toEqual([{ phone: '+34611111111', pin: '9876', deviceId: 'device-1' }]);
  });

  it('is removed by an owner, even out of the preview, and never through the signed-in accounts’ route', async () => {
    const s = setup({ preview: false, broker: CONNECTED, secret: STORED });
    expect((await s.call('bea', 'DELETE', `${START}?org=${ORG}`)).status).toBe(403);
    expect(await s.call('ana', 'DELETE', `${START}?org=${ORG}`)).toEqual({ status: 200, json: { ok: true } });
    expect(s.removed).toEqual([ORG]);
    expect(s.stored()).toBeNull();
    expect((await s.call('ana', 'DELETE', `${START}?org=${ORG}`)).status).toBe(404);
    await expect(disconnectAccount({} as never, 'ana', ORG, 'traderepublic')).rejects.toMatchObject({
      status: 400,
      message: 'a login is removed with DELETE /connections/logins/:provider',
    });
  });

  it('a disconnect takes the logins in progress with it, secret halves included', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED, polls: [{ cookies: SESSION }] });
    const { pendingId } = (await s.call('ana', 'POST', RELOGIN, { orgId: ORG })).json;
    expect(await s.callOther('ana', 'DELETE', `${START}?org=${ORG}`)).toEqual({ status: 200, json: { ok: true } });
    expect(s.pendings.size).toBe(0);
    expect(s.pendingSecrets()).toEqual([]);
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toMatchObject({ status: 404 });
  });

  it('a disconnect while a confirm is checking does not bring the connection back', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED });
    const { pendingId } = (await s.call('ana', 'POST', RELOGIN, { orgId: ORG })).json;
    s.polls.push(async () => {
      // Approved in the app while the owner removes Trade Republic on another instance.
      expect(await s.callOther('ana', 'DELETE', `${START}?org=${ORG}`)).toEqual({ status: 200, json: { ok: true } });
      return { cookies: { ...SESSION, tr_session: 'sess-new' } };
    });
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toEqual({ status: 200, json: { result: 'expired' } });
    expect(s.stored()).toBeNull();
    expect(s.broker()).toBeNull();
    expect(s.saved).toEqual([]);
    expect(s.pendingSecrets()).toEqual([]);
  });

  it('a confirm that fails after the approval leaves no login behind to confirm again', async () => {
    const s = setup({ saveFails: true, polls: [{ cookies: SESSION }] });
    const { pendingId } = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json;
    expect((await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).status).toBe(500);
    expect(s.pendings.size).toBe(0);
    expect(s.pendingSecrets()).toEqual([]);
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toMatchObject({ status: 404 });
  });

  it('one check at a time, whichever instance asks: a second confirm meanwhile waits, and a dead one’s hold runs out', async () => {
    const s = setup();
    const { pendingId } = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json;
    let approve!: () => void;
    const approved = new Promise<void>((resolve) => (approve = resolve));
    s.polls.push(async () => {
      await approved;
      return { cookies: SESSION };
    });
    const first = s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId });
    await new Promise((r) => setTimeout(r, 0));
    expect(await s.callOther('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toEqual({ status: 200, json: { result: 'waiting' } });
    approve();
    expect(await first).toEqual({ status: 200, json: { result: 'ok' } });
    expect(s.calls.filter((c) => c.startsWith('pollLogin'))).toHaveLength(1);

    // An instance that died holding the login: after its hold, the next confirm checks again.
    const t = setup({ polls: ['waiting'] });
    const again = (await t.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json.pendingId as string;
    expect(await t.store.holdPending(again, NOW.toISOString(), new Date(NOW.getTime() + 45_000).toISOString())).toBe(true);
    expect(await t.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId: again })).toEqual({ status: 200, json: { result: 'waiting' } });
    expect(t.calls.filter((c) => c.startsWith('pollLogin'))).toHaveLength(0);
    t.clock.now += 46_000;
    expect(await t.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId: again })).toEqual({ status: 200, json: { result: 'waiting' } });
    expect(t.calls.filter((c) => c.startsWith('pollLogin'))).toHaveLength(1);
  });

  it('a space taken out of the preview reads so on a confirm, even of a login already expired, and nothing is asked', async () => {
    const s = setup();
    const { pendingId } = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json;
    s.flags.preview = false;
    s.clock.now += 10 * MINUTE + 1;
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toMatchObject({ status: 403, json: { error: 'not_in_preview' } });
    expect(s.calls).toEqual(['startLogin']);
  });

  it('one login the sweep cannot remove waits for the next tick; the others still go', async () => {
    const s = setup();
    const first = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json.pendingId as string;
    // Another organisation's, at the same time: each organisation keeps its own.
    await s.store.startPending({ id: 'other-login', orgId: 'org-2', userId: 'ana', at: NOW.toISOString() });
    const remove = s.vault.remove.bind(s.vault);
    s.vault.remove = async (name) => {
      if (name === pendingLoginSecretName(ORG, first)) throw new Error('vault down');
      return remove(name);
    };
    s.clock.now += 11 * MINUTE;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await sweepPendingLogins(s.deps)).toBe(1);
      expect(error.mock.calls.map((c) => (JSON.parse(String(c[0])) as { message: string }).message)).toEqual(['engine.traderepublic.pending.sweep.failed']);
    } finally {
      error.mockRestore();
    }
    expect([...s.pendings.keys()]).toEqual([first]);
    s.vault.remove = remove;
    expect(await sweepPendingLogins(s.deps)).toBe(1);
    expect(s.pendings.size).toBe(0);
  });

  it('a login nobody confirmed is swept, its secret half first, by the tick or the next start', async () => {
    const s = setup();
    const { pendingId } = (await s.call('ana', 'POST', START, { orgId: ORG, phone: PHONE, pin: PIN })).json;
    s.clock.now += 9 * MINUTE;
    expect(await sweepPendingLogins(s.deps)).toBe(0);
    s.clock.now += 2 * MINUTE;
    expect(await sweepPendingLogins(s.deps)).toBe(1);
    expect(s.pendings.size).toBe(0);
    expect(s.pendingSecrets()).toEqual([]);
    expect(await s.call('ana', 'POST', CONFIRM, { orgId: ORG, pendingId })).toMatchObject({ status: 404 });
  });

  it('answers 503 where it is off', async () => {
    const app = createApp({
      store: {} as never,
      vault: new MemoryVault(),
      checks: {} as never,
      userFromToken: async () => 'ana',
      chat: { chat: {} as never, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
      accounts: {} as never,
      actions: {} as never,
    });
    const res = await app.request(START, { method: 'POST', headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId: ORG }) });
    expect(res.status).toBe(503);
  });
});

describe('the Trade Republic tools', () => {
  it('belong to `traderepublic`, only read, and an agent with every account does not get them', async () => {
    const tools = await tradeRepublicTools(setup({ broker: CONNECTED, secret: STORED }).deps, ORG);
    expect(tools.specs.map((t) => t.name)).toEqual(['tr_cartera', 'tr_efectivo', 'tr_movimientos']);
    expect(tools.specs.every((t) => !tools.writes(t.name))).toBe(true);
    expect(tools.providerOf?.('tr_cartera')).toBe('traderepublic');
    expect(tools.accountProviders).toEqual(['traderepublic']);
    // Dirección: accounts == null.
    expect(restrictTo(tools, null).specs).toEqual([]);
    expect((await restrictTo(tools, null).run('tr_cartera', {})).isError).toBe(true);
    expect(restrictTo(tools, ['traderepublic']).specs).toHaveLength(3);
  });

  it('none without Trade Republic connected', async () => {
    expect(await tradeRepublicTools(setup().deps, ORG)).toBe(NO_TOOLS);
  });

  it('failing, the tools stay and every one says it is not in these figures, without asking Trade Republic', async () => {
    const s = setup({ broker: { ...CONNECTED, status: 'failing' }, secret: STORED });
    const tools = await tradeRepublicTools(s.deps, ORG);
    expect(tools.specs.map((t) => t.name)).toEqual(['tr_cartera', 'tr_efectivo', 'tr_movimientos']);
    expect(tools.accounts).toEqual(['Trade Republic: pide aprobar el acceso otra vez en Conexiones; no se puede leer (herramientas tr_*)']);
    const NOTE = 'Trade Republic pide aprobar el acceso otra vez: no está en estas cifras.';
    for (const [name, input] of [['tr_cartera', {}], ['tr_efectivo', {}], ['tr_movimientos', { desde: '2026-12-01' }]] as const) {
      expect(await tools.run(name, input)).toEqual({ content: NOTE, isError: true });
    }
    expect(s.calls).toEqual([]);
  });

  it('tr_cartera: each position with its gain, one without a price said and left out of the totals', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED });
    const out = await run(s, 'tr_cartera');
    expect(out.isError).toBe(false);
    expect(out.content.split('\n')).toEqual([
      'Tu cartera en Trade Republic (3 posiciones):',
      '- Ejemplo World ETF (XX0000000001): 12,5 acciones · precio medio 80,50 EUR · precio 100,00 EUR · valor 1250,00 EUR · ganancia +243,75 EUR (+24,22 %)',
      '- Moneda Inventada (XX0000000009): 0,0125 unidades · precio medio 30000,00 EUR · precio 40000,00 EUR · valor 500,00 EUR · ganancia +125,00 EUR (+33,33 %)',
      '- XX0000000002: 3 acciones · precio medio 150,00 EUR · sin precio ahora mismo: fuera del total',
      'Total en EUR: invertido 1381,25 EUR · valor 1750,00 EUR · ganancia +368,75 EUR (+26,70 %)',
      '1 posición sin precio ahora mismo no cuenta en el total.',
    ]);
  });

  it('tr_cartera with nothing held says so', async () => {
    const out = await run(setup({ broker: CONNECTED, secret: STORED, portfolio: [] }), 'tr_cartera');
    expect(out).toEqual({ content: 'No tienes posiciones en Trade Republic.', isError: false });
  });

  it('tr_efectivo: the cash in each currency', async () => {
    const out = await run(setup({ broker: CONNECTED, secret: STORED }), 'tr_efectivo');
    expect(out).toEqual({ content: 'Efectivo en Trade Republic:\n- 1234,56 EUR', isError: false });
  });

  it('tr_movimientos: one line per movement, oldest first, with what came in and went out', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED });
    const out = await run(s, 'tr_movimientos', { desde: '2026-11-16' });
    expect(out.isError).toBe(false);
    expect(out.content.split('\n')).toEqual([
      'Movimientos de Trade Republic desde el 2026-11-16 (3):',
      '2026-11-20 · -60,00 EUR · Ficticia Holdings · Orden de compra · cancelado',
      '2026-12-01 · +500,00 EUR · Juan Ejemplo',
      '2026-12-09 · -100,00 EUR · Ejemplo World ETF · Plan de inversión ejecutado',
      'En EUR: entradas +500,00 EUR, salidas -100,00 EUR.',
    ]);
    expect(s.calls).toContain('transactions 2026-11-16');
    expect((await run(s, 'tr_movimientos', { desde: '2026-12-10' })).content).toBe('No hay movimientos de Trade Republic desde el 2026-12-10.');
  });

  it('tr_movimientos refuses a day that is not one, is after today or is more than 24 months back', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED });
    expect(await run(s, 'tr_movimientos', { desde: '2026-02-30' })).toEqual({ content: '`desde` tiene que ser una fecha AAAA-MM-DD.', isError: true });
    expect(await run(s, 'tr_movimientos', {})).toEqual({ content: '`desde` tiene que ser una fecha AAAA-MM-DD.', isError: true });
    expect(await run(s, 'tr_movimientos', { desde: '2026-12-12' })).toEqual({ content: '`desde` no puede ser después de hoy.', isError: true });
    expect(await run(s, 'tr_movimientos', { desde: '2024-12-10' })).toEqual({ content: 'Solo puedo leer hasta 24 meses atrás: desde el 2024-12-11.', isError: true });
    expect(s.calls).toEqual([]);
  });

  it('a read too long to show whole keeps its totals, and says how many it left out', async () => {
    const many: TrTransaction[] = Array.from({ length: 400 }, (_, i) => ({
      id: `t${i}`,
      date: '2026-12-02',
      title: `Comercio inventado número ${i} con un nombre largo`,
      subtitle: 'Pago con tarjeta',
      amount: -1,
      currency: 'EUR',
      status: 'EXECUTED',
      eventType: 'CARD_TRANSACTION',
    }));
    const out = await run(setup({ broker: CONNECTED, secret: STORED, transactions: many }), 'tr_movimientos', { desde: '2026-12-01' });
    expect(out.content.length).toBeLessThanOrEqual(TOOL_OUTPUT_LIMIT);
    expect(out.content.split('\n').at(-1)).toBe('En EUR: entradas 0,00 EUR, salidas -400,00 EUR.');
    expect(out.content).toMatch(/…y \d+ movimientos más que no caben aquí/);
  });

  it('refreshed cookies are written back to the vault, the whole jar; unchanged ones are not', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED, fresh: 'refreshed' });
    s.clock.now += 5 * MINUTE;
    await run(s, 'tr_efectivo');
    expect(s.stored()).toEqual({ ...STORED, cookies: { ...SESSION, tr_session: 'sess-2', '@sessionAt': String(s.clock.now) } });
    expect(s.calls).toEqual(['fresh', 'cash sess-2']);

    const same = setup({ broker: CONNECTED, secret: STORED });
    await run(same, 'tr_efectivo');
    expect(same.puts).toEqual([]);
  });

  it('three tools at once refresh the session once and write it back once', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED, fresh: 'refreshed' });
    const tools = await tradeRepublicTools(s.deps, ORG);
    const outs = await Promise.all([tools.run('tr_cartera', {}), tools.run('tr_efectivo', {}), tools.run('tr_movimientos', { desde: '2026-11-01' })]);
    expect(outs.every((o) => !o.isError)).toBe(true);
    expect(s.calls.filter((c) => c === 'fresh')).toHaveLength(1);
    expect(s.puts).toEqual([loginSecretName(ORG, 'traderepublic')]);
    expect(s.calls.filter((c) => c !== 'fresh')).toEqual(['portfolio sess-2', 'cash sess-2', 'transactions 2026-11-01']);
  });

  it('a refresh never writes over a session someone else stored meanwhile (a new login)', async () => {
    const relogged = { ...STORED, cookies: { ...SESSION, tr_session: 'sess-relogin', tr_refresh: 'ref-relogin' } };
    let vault: MemoryVault | undefined;
    const s = setup({
      broker: CONNECTED,
      secret: STORED,
      fresh: 'refreshed',
      whileFresh: async () => {
        await vault!.put(loginSecretName(ORG, 'traderepublic'), JSON.stringify(relogged), {});
      },
    });
    vault = s.vault;
    expect((await run(s, 'tr_efectivo')).isError).toBe(false);
    expect(s.stored()).toEqual(relogged);
  });

  it('reads Trade Republic at most every 15 minutes for the portfolio and cash, every hour for movements', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED });
    await run(s, 'tr_cartera');
    await run(s, 'tr_efectivo');
    await run(s, 'tr_movimientos', { desde: '2026-11-01' });
    s.clock.now += 14 * MINUTE;
    await run(s, 'tr_cartera');
    await run(s, 'tr_efectivo');
    // A later day is served by what was read since an earlier one.
    await run(s, 'tr_movimientos', { desde: '2026-12-01' });
    expect(s.calls.filter((c) => c !== 'fresh')).toEqual(['portfolio sess-1', 'cash sess-1', 'transactions 2026-11-01']);
    s.clock.now += 2 * MINUTE;
    await run(s, 'tr_cartera');
    await run(s, 'tr_movimientos', { desde: '2026-12-01' });
    expect(s.calls.filter((c) => c !== 'fresh')).toEqual(['portfolio sess-1', 'cash sess-1', 'transactions 2026-11-01', 'portfolio sess-1']);
    // An earlier day than what was read is read again.
    await run(s, 'tr_movimientos', { desde: '2026-10-01' });
    expect(s.calls.at(-1)).toBe('transactions 2026-10-01');
  });

  it('TrSessionGone: the row turns failing, the owner who connected it gets one push a day, and the tool says what to do', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED, fresh: 'gone' });
    const tools = await tradeRepublicTools(s.deps, ORG);
    expect(await tools.run('tr_cartera', {})).toEqual({ content: GONE, isError: true });
    expect(s.statuses).toEqual([{ id: 'b1', version: CONNECTED.version, status: 'failing' }]);
    expect(s.broker()?.status).toBe('failing');
    expect(s.notices).toEqual([
      { userId: 'ana', orgId: ORG, title: 'Jaime', body: 'Trade Republic pide aprobar el acceso otra vez.', route: '/empresa/conexiones/traderepublic', key: 'tr-relogin:b1:2026-12-11' },
    ]);
    // A second call that same day queues nothing new, and never starts a login by itself.
    expect(await tools.run('tr_efectivo', {})).toEqual({ content: GONE, isError: true });
    expect(s.notices).toHaveLength(1);
    expect(s.calls.filter((c) => c === 'startLogin')).toEqual([]);
  });

  it('TrSessionGone from the read itself is the session over too', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED, portfolio: new TrSessionGone() });
    expect(await run(s, 'tr_cartera')).toEqual({ content: GONE, isError: true });
    expect(s.broker()?.status).toBe('failing');
    expect(s.notices).toHaveLength(1);
  });

  it('TrSessionGone with whoever connected it no longer an owner: every owner is told', async () => {
    const s = setup({ broker: { ...CONNECTED, connectedBy: 'zoe' }, secret: STORED, fresh: 'gone' });
    await run(s, 'tr_cartera');
    expect(s.notices.map((n) => n.userId)).toEqual(['ana', 'carla']);
  });

  it('any other failure is a temporary one: the row stays as it is, and nothing secret is said', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED, portfolio: new Error('Trade Republic position without netSize') });
    const out = await run(s, 'tr_cartera');
    expect(out).toEqual({ content: 'Trade Republic no ha contestado o ha fallado. Prueba otra vez en un momento.', isError: true });
    expect(s.statuses).toEqual([]);
    expect(s.notices).toEqual([]);
    const refresh = setup({ broker: CONNECTED, secret: STORED, fresh: new Error('Trade Republic session refresh failed: 503') });
    expect((await run(refresh, 'tr_efectivo')).content).toBe('Trade Republic no ha contestado o ha fallado. Prueba otra vez en un momento.');
    expect(refresh.statuses).toEqual([]);
  });

  it('never shows the phone, the PIN, the device or a cookie', async () => {
    const s = setup({ broker: CONNECTED, secret: STORED });
    const outs = [await run(s, 'tr_cartera'), await run(s, 'tr_efectivo'), await run(s, 'tr_movimientos', { desde: '2026-11-01' })];
    for (const o of outs) for (const secret of [PHONE, PIN, 'device-1', 'sess-1', 'ref-1', 'claims-1']) expect(o.content).not.toContain(secret);
  });

  it('a row with no secret behind it turns failing and asks to connect it again', async () => {
    const s = setup({ broker: CONNECTED });
    expect(await run(s, 'tr_cartera')).toEqual({ content: 'Trade Republic no está bien conectado: vuelve a conectarlo en Conexiones.', isError: true });
    expect(s.broker()?.status).toBe('failing');
    expect(s.notices).toEqual([]);
  });
});

describe('loginSecretName', () => {
  it('is one per organisation and provider, made of allowed characters', () => {
    expect(loginSecretName(ORG, 'traderepublic')).toMatch(/^org-10000000-0000-0000-0000-000000000001-login-[0-9a-f]{16}$/);
    expect(loginSecretName(OTHER_ORG, 'traderepublic')).not.toBe(loginSecretName(ORG, 'traderepublic'));
  });
});
