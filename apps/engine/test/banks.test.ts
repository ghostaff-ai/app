// The banks (banks.ts): the routes through createApp with an in-memory store and Enable Banking answering from a fake
// fetch, and the tools read through the real client. Against Postgres: banks.db.test.ts.

import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type Attempt, disconnectAccount, NotConfigured } from '../src/accounts';
import { createApp } from '../src/app';
import { type ConnectionSecretOrphan, secretNameOf } from '../src/connectionSecretOrphans';
import { type Bank, type BankDeps, type BankRecord, type BankStore, bankTools, warnExpiringBanks } from '../src/banks';
import { EnableBanking } from '../src/enableBanking';
import { FinanceCache } from '../src/finance';
import type { Notice } from '../src/notify';
import { NO_TOOLS, restrictTo, TOOL_OUTPUT_LIMIT } from '../src/tools';
import { bankSecretName, MemoryVault } from '../src/vault';

const ORG = '10000000-0000-0000-0000-000000000001';
const NOW = new Date('2026-12-11T10:00:00Z');
const HOUR = 3600_000;
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const APP = { appId: 'app-123', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };

const ASPSPS = {
  aspsps: [
    { name: 'CaixaBank', country: 'ES', maximum_consent_validity: 15552000 },
    { name: 'Revolut', country: 'ES', maximum_consent_validity: 15552000 },
  ],
};

const SESSION = {
  session_id: 'sess-0001',
  access: { valid_until: '2027-06-09T10:00:00Z' },
  aspsp: { name: 'CaixaBank', country: 'ES' },
  accounts: [
    { uid: 'uid-cc', name: 'Ana Titular Pérez', account_id: { iban: 'ES0000000000000012345678' }, currency: 'EUR', cash_account_type: 'CACC' },
    { uid: 'uid-sv', name: 'Ana Titular Pérez', account_id: { other: { identification: 'SPACE-9' } }, currency: 'EUR', cash_account_type: 'SVGS' },
  ],
};

const balance = (amount: string, currency = 'EUR') => ({
  balances: [
    { balance_amount: { currency, amount: '-1.00' }, balance_type: 'FWAV', reference_date: '2026-12-10' },
    { balance_amount: { currency, amount }, balance_type: 'CLBD', reference_date: '2026-12-10' },
  ],
});

const PAGE_1 = {
  transactions: [
    {
      transaction_amount: { currency: 'EUR', amount: '12.50' },
      credit_debit_indicator: 'DBIT',
      creditor: { name: 'Supermercado Ficticio' },
      merchant_category_code: '5411',
      status: 'BOOK',
      booking_date: '2026-12-05',
      remittance_information: ['COMPRA', 'TARJETA 0000'],
    },
  ],
  continuation_key: 'k2',
};
const PAGE_2 = {
  transactions: [
    {
      transaction_amount: { currency: 'EUR', amount: '1500.00' },
      credit_debit_indicator: 'CRDT',
      debtor: { name: 'Empresa Inventada SL' },
      status: 'BOOK',
      booking_date: '2026-12-01',
      remittance_information: ['NOMINA', 'DESDE ES9121000418450200051332'],
    },
    {
      transaction_amount: { currency: 'USD', amount: '3.00' },
      credit_debit_indicator: 'DBIT',
      creditor: { name: 'Tienda USA' },
      status: 'PDNG',
      booking_date: '2026-12-04',
    },
  ],
  continuation_key: null,
};

type Answer = { status: number; json?: unknown };

/** Enable Banking as a fake fetch: each path answers its fixture unless a test overrides it. */
function fakeBank(over: Record<string, Answer | ((url: URL) => Answer)> = {}) {
  const calls: { method: string; path: string; url: URL; body: unknown }[] = [];
  const f = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: url.pathname, url, body });
    const key = `${method} ${url.pathname}`;
    const o = over[key];
    const a: Answer = typeof o === 'function' ? o(url) : (o ?? defaultAnswer(method, url));
    return new Response(a.status === 204 ? null : JSON.stringify(a.json ?? {}), { status: a.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

function defaultAnswer(method: string, url: URL): Answer {
  const p = url.pathname;
  if (p === '/aspsps') return { status: 200, json: ASPSPS };
  if (p === '/auth') return { status: 200, json: { url: 'https://auth.enablebanking.com/start?x=1', authorization_id: 'a1' } };
  if (p === '/sessions' && method === 'POST') return { status: 200, json: SESSION };
  if (p.startsWith('/sessions/') && method === 'GET') return { status: 200, json: { status: 'AUTHORIZED', access: { valid_until: '2027-06-09T10:00:00Z' } } };
  if (p.startsWith('/sessions/') && method === 'DELETE') return { status: 200, json: {} };
  if (p.endsWith('/balances')) return { status: 200, json: p.includes('uid-sv') ? balance('0.00') : balance('1234.56') };
  if (p.endsWith('/transactions')) {
    if (p.includes('uid-sv')) return { status: 200, json: { transactions: [], continuation_key: null } };
    return { status: 200, json: url.searchParams.get('continuation_key') === 'k2' ? PAGE_2 : PAGE_1 };
  }
  return { status: 404, json: {} };
}

function memoryStore(rows: (Bank & { orgId: string })[] = [], preview = true) {
  const statuses: { id: string; version: string; status: string }[] = [];
  const store: BankStore = {
    membership: async (_org, user) => (user === 'ana' || user === 'carla' ? { role: 'owner', displayName: user === 'ana' ? 'Ana' : 'Carla' } : user === 'bea' ? { role: 'member', displayName: 'Bea' } : null),
    inPreview: async () => preview,
    banks: async (orgId) => rows.filter((r) => r.orgId === orgId),
    saveBank: async (r: BankRecord) => {
      const at = rows.findIndex((x) => x.orgId === r.orgId && x.name.toLowerCase() === r.name.toLowerCase());
      const row = { orgId: r.orgId, id: at >= 0 ? rows[at]!.id : `b${rows.length + 1}`, name: r.name, status: 'ok' as const, version: r.at, validUntil: r.validUntil, accounts: r.accounts, connectedBy: r.connectedBy };
      if (at >= 0) rows[at] = row;
      else rows.push(row);
      return row.id;
    },
    setBankStatus: async (orgId, id, version, status) => {
      statuses.push({ id, version, status });
      const r = rows.find((x) => x.orgId === orgId && x.id === id && x.version === version);
      if (r) r.status = status;
    },
    removeBank: async (orgId, id) => {
      const at = rows.findIndex((x) => x.orgId === orgId && x.id === id);
      if (at >= 0) rows.splice(at, 1);
    },
    expiring: async (before) =>
      rows.filter((r) => r.status === 'ok' && r.validUntil < before).map((r) => ({ id: r.id, orgId: r.orgId, orgName: 'Jaime', bank: r.name, validUntil: r.validUntil, version: r.version, connectedBy: r.connectedBy })),
    owners: async () => ['ana', 'carla'],
  };
  return { store, rows, statuses };
}

function memoryAttempts() {
  const attempts = new Map<string, Attempt>();
  return {
    attempts,
    store: {
      membership: async () => null,
      createAttempt: async (a: Omit<Attempt, 'createdAt'>) => void attempts.set(a.state, { ...a, createdAt: new Date(clock.now).toISOString() }),
      findAttempt: async (state: string) => attempts.get(state) ?? null,
      takeAttempt: async (state: string, provider: string) => {
        const a = attempts.get(state) ?? null;
        if (!a || a.provider !== provider) return null;
        attempts.delete(state);
        return a;
      },
      upsertAccount: async () => {},
      removeAccount: async () => {},
      setStatus: async () => {},
      accounts: async () => [],
    },
  };
}

const clock = { now: NOW.getTime() };

function setup(opts: { preview?: boolean; over?: Parameters<typeof fakeBank>[0]; configured?: boolean; rows?: (Bank & { orgId: string })[] } = {}) {
  clock.now = NOW.getTime();
  const { f, calls } = fakeBank(opts.over);
  const { store, rows, statuses } = memoryStore(opts.rows, opts.preview ?? true);
  const att = memoryAttempts();
  const vault = new MemoryVault();
  const now = () => new Date(clock.now);
  /** The secrets queued, and whether the vault had each already when it was queued. */
  const queued: { o: ConnectionSecretOrphan; written: boolean }[] = [];
  const banks: BankDeps = {
    store,
    attempts: att.store,
    vault,
    client: async () => {
      if (opts.configured === false) throw new NotConfigured('banco');
      return new EnableBanking(APP, f, now);
    },
    publicUrl: 'https://engine.example',
    returnOrigins: ['https://app.example'],
    cache: new FinanceCache(),
    secrets: { queue: async (o) => void queued.push({ o, written: vault.secrets.has(secretNameOf(o)) }) },
    now,
  };
  const app = createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
    chat: { chat: {} as never, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
    accounts: { accounts: att.store, vault, providers: {}, publicUrl: 'https://engine.example', returnOrigins: ['https://app.example'], tools: [] },
    actions: {} as never,
    banks,
  });
  const call = async (user: string, method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, headers: { Authorization: `Bearer token-${user}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown>, location: res.headers.get('Location') };
  };
  return { app, call, calls, rows, statuses, attempts: att.attempts, vault, banks, queued };
}

/** Starts a connect as `user` and comes back from the bank: the state and code the app finishes with. */
async function startAndReturn(s: ReturnType<typeof setup>, user = 'ana') {
  const started = await s.call(user, 'POST', '/connections/banks/start', { orgId: ORG, bank: 'CaixaBank', returnTo: 'ghostaff://conexiones' });
  expect(started.status).toBe(200);
  const state = [...s.attempts.keys()][0]!;
  const back = await s.app.request(`/connections/oauth/banco/callback?state=${state}&code=code-1`);
  const to = new URL(back.headers.get('Location')!);
  return { state, code: to.searchParams.get('code')!, to };
}

/** A connected CaixaBank, as finish leaves it. */
async function connected(over: Parameters<typeof fakeBank>[0] = {}) {
  const s = setup({ over });
  const { state, code } = await startAndReturn(s);
  expect((await s.call('ana', 'POST', '/connections/banks/finish', { state, code })).json).toEqual({ result: 'ok' });
  s.calls.length = 0;
  return s;
}

const run = async (s: ReturnType<typeof setup>, name: string, input: unknown = {}) => (await bankTools(s.banks, ORG)).run(name, input);

describe('the banks’ routes', () => {
  it('refuse an organisation not in the preview, and anyone but an owner', async () => {
    const s = setup({ preview: false });
    expect(await s.call('ana', 'GET', `/connections/banks/list?org=${ORG}`)).toMatchObject({ status: 403, json: { error: 'not_in_preview' } });
    expect(await s.call('ana', 'POST', '/connections/banks/start', { orgId: ORG, bank: 'CaixaBank', returnTo: 'ghostaff://x' })).toMatchObject({
      status: 403,
      json: { error: 'not_in_preview' },
    });
    expect(s.calls).toEqual([]);
    const open = setup();
    expect((await open.call('bea', 'GET', `/connections/banks/list?org=${ORG}`)).status).toBe(403);
    expect((await open.call('bea', 'POST', '/connections/banks/start', { orgId: ORG, bank: 'CaixaBank', returnTo: 'ghostaff://x' })).status).toBe(403);
  });

  it('list the banks Enable Banking offers in Spain, by name', async () => {
    const s = setup();
    expect(await s.call('ana', 'GET', `/connections/banks/list?org=${ORG}`)).toMatchObject({ status: 200, json: { banks: ['CaixaBank', 'Revolut'] } });
    expect(s.calls.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`)).toEqual(['GET /aspsps?country=ES&psu_type=personal']);
  });

  it('an empty list of banks is not one: refused, and asked again next time', async () => {
    let empty = true;
    const s = setup({ over: { 'GET /aspsps': (url) => (empty ? { status: 200, json: { aspsps: [] } } : defaultAnswer('GET', url)) } });
    expect((await s.call('ana', 'GET', `/connections/banks/list?org=${ORG}`)).json).toMatchObject({ error: 'provider_unavailable' });
    empty = false;
    expect((await s.call('ana', 'GET', `/connections/banks/list?org=${ORG}`)).json).toEqual({ banks: ['CaixaBank', 'Revolut'] });
  });

  it('answer 503 until our Enable Banking app is in the vault', async () => {
    const s = setup({ configured: false });
    expect(await s.call('ana', 'GET', `/connections/banks/list?org=${ORG}`)).toMatchObject({ status: 503, json: { error: 'provider_not_configured' } });
    expect(await s.call('ana', 'POST', '/connections/banks/start', { orgId: ORG, bank: 'CaixaBank', returnTo: 'ghostaff://x' })).toMatchObject({
      status: 503,
      json: { error: 'provider_not_configured' },
    });
  });

  it('start keeps an attempt for `banco` and returns the bank’s sign-in page, asking for the bank’s longest consent', async () => {
    const s = setup();
    const r = await s.call('ana', 'POST', '/connections/banks/start', { orgId: ORG, bank: 'CaixaBank', returnTo: 'ghostaff://conexiones' });
    expect(r).toMatchObject({ status: 200, json: { url: 'https://auth.enablebanking.com/start?x=1' } });
    const [attempt] = [...s.attempts.values()];
    expect(attempt).toMatchObject({ orgId: ORG, userId: 'ana', provider: 'banco', returnTo: 'ghostaff://conexiones' });
    expect(attempt!.codeVerifier.length).toBeGreaterThanOrEqual(43);
    const auth = s.calls.find((c) => c.path === '/auth')!;
    expect(auth.body).toEqual({
      access: { valid_until: new Date(NOW.getTime() + 15552000_000).toISOString() },
      aspsp: { name: 'CaixaBank', country: 'ES' },
      state: attempt!.state,
      redirect_url: 'https://engine.example/connections/oauth/banco/callback',
      psu_type: 'personal',
    });
  });

  it('start refuses a bank Enable Banking does not offer, and a return address outside the app', async () => {
    const s = setup();
    expect(await s.call('ana', 'POST', '/connections/banks/start', { orgId: ORG, bank: 'Banco Pirata', returnTo: 'ghostaff://x' })).toMatchObject({
      status: 400,
      json: { error: 'bad_bank' },
    });
    expect(await s.call('ana', 'POST', '/connections/banks/start', { orgId: ORG, bank: 'CaixaBank', returnTo: 'https://evil.example/x' })).toMatchObject({
      status: 400,
      json: { error: 'bad_return' },
    });
    expect(s.attempts.size).toBe(0);
  });

  it('the bank sends the browser back through the accounts’ callback, with the code for the app', async () => {
    const s = setup();
    const { state, to } = await startAndReturn(s);
    expect(to.protocol).toBe('ghostaff:');
    expect(Object.fromEntries(to.searchParams)).toEqual({ connected: 'banco', state, code: 'code-1' });
    const cancelled = setup();
    await cancelled.call('ana', 'POST', '/connections/banks/start', { orgId: ORG, bank: 'CaixaBank', returnTo: 'ghostaff://c' });
    const st = [...cancelled.attempts.keys()][0]!;
    const back = await cancelled.app.request(`/connections/oauth/banco/callback?state=${st}&error=access_denied&error_description=Cancelled+by+user`);
    expect(new URL(back.headers.get('Location')!).searchParams.get('result')).toBe('denied');
  });

  it('start and finish refuse a body too big to be one before reading it', async () => {
    const s = setup();
    const pad = 'x'.repeat(17 * 1024);
    expect(await s.call('ana', 'POST', '/connections/banks/start', { orgId: ORG, bank: 'CaixaBank', returnTo: 'ghostaff://conexiones', pad })).toMatchObject({ status: 413, json: { error: 'too_big' } });
    expect(await s.call('ana', 'POST', '/connections/banks/finish', { state: 's', code: 'c', pad })).toMatchObject({ status: 413, json: { error: 'too_big' } });
    expect(s.calls).toEqual([]);
    expect(s.attempts.size).toBe(0);
  });

  it('finish refuses anyone but who started, and the attempt is spent', async () => {
    const s = setup();
    const { state, code } = await startAndReturn(s);
    expect(await s.call('carla', 'POST', '/connections/banks/finish', { state, code })).toMatchObject({ status: 403, json: { error: 'not_yours' } });
    expect((await s.call('ana', 'POST', '/connections/banks/finish', { state, code })).status).toBe(404);
    expect(s.rows).toEqual([]);
    expect(s.calls.some((c) => c.path === '/sessions')).toBe(false);
  });

  it('finish after ten minutes is expired, and nothing is asked of the bank', async () => {
    const s = setup();
    const { state, code } = await startAndReturn(s);
    clock.now += 11 * 60_000;
    expect(await s.call('ana', 'POST', '/connections/banks/finish', { state, code })).toMatchObject({ status: 200, json: { result: 'expired' } });
    expect(s.calls.some((c) => c.path === '/sessions')).toBe(false);
  });

  it('finish refuses an organisation taken out of the preview meanwhile', async () => {
    const s = setup();
    const { state, code } = await startAndReturn(s);
    s.banks.store.inPreview = async () => false;
    expect(await s.call('ana', 'POST', '/connections/banks/finish', { state, code })).toMatchObject({ status: 403, json: { error: 'not_in_preview' } });
  });

  it('finish keeps the session in the vault and only names, currencies and last four digits in the row', async () => {
    const s = setup();
    const { state, code } = await startAndReturn(s);
    expect(await s.call('ana', 'POST', '/connections/banks/finish', { state, code })).toMatchObject({ status: 200, json: { result: 'ok' } });
    expect(s.calls.find((c) => c.path === '/sessions')?.body).toEqual({ code: 'code-1' });

    // Never the account's name at the bank: it is the holder's (real data showed the person's full name on each).
    const accounts = [
      { label: 'cuenta EUR ···5678', currency: 'EUR', ibanLast4: '5678', kind: 'current' },
      { label: 'hucha EUR 1', currency: 'EUR', ibanLast4: null, kind: 'savings' },
    ];
    expect(s.rows).toEqual([
      { orgId: ORG, id: 'b1', name: 'CaixaBank', status: 'ok', version: NOW.toISOString(), validUntil: '2027-06-09T10:00:00.000Z', accounts, connectedBy: 'ana' },
    ]);
    const row = JSON.stringify(s.rows);
    for (const secret of ['uid-cc', 'uid-sv', 'sess-0001', 'ES00000000', '12345678', 'Titular']) expect(row).not.toContain(secret);

    const secret = s.vault.secrets.get(bankSecretName(ORG, 'CaixaBank'));
    expect(JSON.parse(secret!.value)).toEqual({
      sessionId: 'sess-0001',
      accounts: [
        { uid: 'uid-cc', label: 'cuenta EUR ···5678', currency: 'EUR', ibanLast4: '5678', kind: 'current' },
        { uid: 'uid-sv', label: 'hucha EUR 1', currency: 'EUR', ibanLast4: null, kind: 'savings' },
      ],
      validUntil: '2027-06-09T10:00:00.000Z',
    });
    expect(secret!.labels).toEqual({ org_id: ORG, provider: 'banco', kind: 'bank' });
    // Queued before it was written: if the row had failed, the tick would remove it (connectionSecretOrphans.ts).
    expect(s.queued).toEqual([{ o: { orgId: ORG, kind: 'bank', key: 'CaixaBank' }, written: false }]);
  });

  it('finish with a session that gives no account keeps nothing and ends it', async () => {
    const s = setup({ over: { 'POST /sessions': { status: 200, json: { ...SESSION, accounts: [] } } } });
    const { state, code } = await startAndReturn(s);
    expect((await s.call('ana', 'POST', '/connections/banks/finish', { state, code })).json).toEqual({ result: 'missing_scopes' });
    expect(s.rows).toEqual([]);
    expect(s.calls.some((c) => c.method === 'DELETE' && c.path === '/sessions/sess-0001')).toBe(true);
  });

  it('finish fails when Enable Banking refuses the code', async () => {
    const s = setup({ over: { 'POST /sessions': { status: 422, json: {} } } });
    const { state, code } = await startAndReturn(s);
    expect((await s.call('ana', 'POST', '/connections/banks/finish', { state, code })).json).toEqual({ result: 'failed' });
    expect(s.rows).toEqual([]);
    expect(s.vault.secrets.size).toBe(0);
  });

  it('connecting the same bank again renews the one row and ends the old session', async () => {
    const s = await connected();
    s.vault.secrets.set(bankSecretName(ORG, 'CaixaBank'), { value: JSON.stringify({ sessionId: 'sess-old', accounts: [], validUntil: 'x' }), labels: {} });
    clock.now += HOUR;
    const { state, code } = await startAndReturn(s);
    expect((await s.call('ana', 'POST', '/connections/banks/finish', { state, code })).json).toEqual({ result: 'ok' });
    expect(s.rows.map((r) => [r.id, r.version])).toEqual([['b1', new Date(clock.now).toISOString()]]);
    expect(s.calls.some((c) => c.method === 'DELETE' && c.path === '/sessions/sess-old')).toBe(true);
  });

  it('remove a bank: its session ended, its secret and its row gone; owners only', async () => {
    const s = await connected();
    expect((await s.call('bea', 'DELETE', `/connections/banks/b1?org=${ORG}`)).status).toBe(403);
    expect((await s.call('ana', 'DELETE', `/connections/banks/otro?org=${ORG}`)).status).toBe(404);
    expect(await s.call('ana', 'DELETE', `/connections/banks/b1?org=${ORG}`)).toMatchObject({ status: 200, json: { ok: true } });
    expect(s.rows).toEqual([]);
    expect(s.vault.secrets.size).toBe(0);
    expect(s.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['DELETE /sessions/sess-0001']);
  });

  it('a bank is never removed through the signed-in accounts’ route', async () => {
    await expect(disconnectAccount({} as never, 'ana', ORG, 'banco')).rejects.toMatchObject({ status: 400 });
  });

  it('answer 503 where banks are off', async () => {
    const app = createApp({
      store: {} as never,
      vault: new MemoryVault(),
      checks: {} as never,
      userFromToken: async () => 'ana',
      chat: { chat: {} as never, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
      accounts: {} as never,
      actions: {} as never,
    });
    expect((await app.request(`/connections/banks/list?org=${ORG}`, { headers: { Authorization: 'Bearer t' } })).status).toBe(503);
  });
});

describe('the banks’ tools', () => {
  it('belong to `banco`, only read, and an agent with every account does not get them', async () => {
    const s = await connected();
    const tools = await bankTools(s.banks, ORG);
    expect(tools.specs.map((t) => t.name)).toEqual(['banco_cuentas', 'banco_movimientos']);
    expect(tools.specs.every((t) => !tools.writes(t.name))).toBe(true);
    expect(tools.providerOf?.('banco_cuentas')).toBe('banco');
    expect(tools.accountProviders).toEqual(['banco']);
    expect(restrictTo(tools, null).specs).toEqual([]);
    expect(restrictTo(tools, ['banco']).specs).toHaveLength(2);
  });

  it('none for an organisation without a bank', async () => {
    expect(await bankTools(setup().banks, ORG)).toBe(NO_TOOLS);
  });

  it('a bank whose consent is over stays in the tools: every output says it is not in these figures, and the totals say so', async () => {
    const s = await connected();
    s.rows.push({ orgId: ORG, id: 'b9', name: 'Revolut', status: 'failing', version: 'v9', validUntil: '2026-12-01T00:00:00Z', accounts: [{ label: 'cuenta EUR 1', currency: 'EUR', ibanLast4: null, kind: 'current' }], connectedBy: 'ana' });
    const tools = await bankTools(s.banks, ORG);
    expect(tools.specs.map((t) => t.name)).toEqual(['banco_cuentas', 'banco_movimientos']);
    expect(tools.accounts).toEqual([
      'Banco CaixaBank: saldos y movimientos, solo leer (herramientas banco_*)',
      'Banco Revolut: el permiso ha caducado y hay que renovarlo en Conexiones; no se puede leer (herramientas banco_*)',
    ]);
    const NOTE = 'Revolut: el permiso ha caducado, renuévalo en Conexiones; no está en estas cifras.';
    const balances = await tools.run('banco_cuentas', {});
    expect(balances.isError).toBe(false);
    expect(balances.content).toContain('1234,56 EUR');
    expect(balances.content).toContain(NOTE);
    const moves = await tools.run('banco_movimientos', { desde: '2026-12-01' });
    expect(moves.content).toContain('En EUR: entradas +1500,00 EUR, salidas -12,50 EUR (sin contar Revolut).');
    expect(moves.content).toContain(NOTE);
    // Asked for the failing bank alone: only the note, and nothing asked of anyone.
    s.calls.length = 0;
    expect(await tools.run('banco_movimientos', { desde: '2026-12-01', banco: 'revolut' })).toEqual({ content: NOTE, isError: true });
    expect(s.calls).toEqual([]);
    expect(s.calls.some((c) => c.path.includes('Revolut'))).toBe(false);
  });

  it('with every bank failing the tools are still there, and say so without asking the bank', async () => {
    const s = await connected();
    s.rows[0]!.status = 'failing';
    const tools = await bankTools(s.banks, ORG);
    const NOTE = 'CaixaBank: el permiso ha caducado, renuévalo en Conexiones; no está en estas cifras.';
    expect(await tools.run('banco_cuentas', {})).toEqual({ content: NOTE, isError: true });
    expect(await tools.run('banco_movimientos', { desde: '2026-12-01' })).toEqual({ content: NOTE, isError: true });
    expect(s.calls).toEqual([]);
  });

  it('banco_movimientos reads every page, by date, with per-currency totals and no IBAN', async () => {
    const s = await connected();
    const out = await run(s, 'banco_movimientos', { desde: '2026-12-01', hasta: '2026-12-10' });
    expect(out.isError).toBe(false);
    const lines = out.content.split('\n');
    const moves = lines.filter((l) => /^\d{4}-\d{2}-\d{2}/.test(l));
    expect(moves).toEqual([
      '2026-12-01 · +1500,00 EUR · Empresa Inventada SL · NOMINA DESDE ···1332',
      '2026-12-04 · -3,00 USD · Tienda USA · pendiente',
      '2026-12-05 · -12,50 EUR · Supermercado Ficticio · COMPRA TARJETA 0000 · MCC 5411',
    ]);
    expect(out.content).toContain('En EUR: entradas +1500,00 EUR, salidas -12,50 EUR.');
    expect(out.content).toContain('En USD: entradas 0,00 USD, salidas -3,00 USD.');
    expect(out.content).not.toContain('ES9121');
    const tx = s.calls.filter((c) => c.path === '/accounts/uid-cc/transactions');
    expect(tx.map((c) => c.url.searchParams.get('continuation_key'))).toEqual([null, 'k2']);
    // The whole month is asked once, up to today, and kept.
    expect(tx[0]!.url.searchParams.get('date_from')).toBe('2026-12-01');
    expect(tx[0]!.url.searchParams.get('date_to')).toBe('2026-12-11');
  });

  it('banco_movimientos says when the bank had more than it could read', async () => {
    const endless = (url: URL): Answer => ({ status: 200, json: url.pathname.includes('uid-sv') ? { transactions: [] } : { ...PAGE_1, continuation_key: 'more' } });
    const s = await connected({ 'GET /accounts/uid-cc/transactions': endless, 'GET /accounts/uid-sv/transactions': endless });
    const out = await run(s, 'banco_movimientos', { desde: '2026-12-01' });
    expect(s.calls.filter((c) => c.path === '/accounts/uid-cc/transactions')).toHaveLength(30);
    expect(out.content.split('\n').at(-1)).toBe('Hay más movimientos en la cuenta EUR ···5678 de CaixaBank de los que he podido leer: pide un periodo más corto.');
  });

  it('banco_movimientos checks its dates, and the bank and account it is given', async () => {
    const s = await connected();
    for (const input of [{}, { desde: '1/12/2026' }, { desde: '2026-12-05', hasta: '2026-12-01' }]) {
      expect((await run(s, 'banco_movimientos', input)).isError).toBe(true);
    }
    expect(await run(s, 'banco_movimientos', { desde: '2026-12-01', banco: 'Santander' })).toEqual({
      content: 'No hay ningún banco Santander conectado. Los conectados: CaixaBank.',
      isError: true,
    });
    const one = await run(s, 'banco_movimientos', { desde: '2026-12-01', banco: 'caixabank', cuenta: '5678' });
    expect(one.isError).toBe(false);
    expect(s.calls.some((c) => c.path === '/accounts/uid-sv/transactions')).toBe(false);
  });

  it('banco_movimientos reads at most 24 months back, so a broad call cannot spend the bank’s reads', async () => {
    const s = await connected();
    expect(await run(s, 'banco_movimientos', { desde: '2024-12-10' })).toEqual({
      content: 'Solo puedo leer hasta 24 meses atrás: desde el 2024-12-11.',
      isError: true,
    });
    expect(s.calls).toEqual([]);
    expect((await run(s, 'banco_movimientos', { desde: '2024-12-11', hasta: '2024-12-31' })).isError).toBe(false);
  });

  it('a read too long to show whole keeps its totals and its notes, and says how many movements it left out', async () => {
    const many = {
      transactions: Array.from({ length: 400 }, (_, i) => ({
        transaction_amount: { currency: 'EUR', amount: '1.00' },
        credit_debit_indicator: 'DBIT',
        creditor: { name: `Comercio ${i}` },
        status: 'BOOK',
        booking_date: `2026-12-${String(1 + (i % 10)).padStart(2, '0')}`,
        remittance_information: ['COMPRA CON UN CONCEPTO BASTANTE LARGO PARA OCUPAR SITIO'],
      })),
    };
    const s = await connected({
      'GET /accounts/uid-cc/transactions': { status: 200, json: many },
      'GET /accounts/uid-sv/transactions': { status: 400, json: { error: 'ASPSP_ERROR' } },
    });
    const out = await run(s, 'banco_movimientos', { desde: '2026-12-01' });
    expect(out.content.length).toBeLessThanOrEqual(TOOL_OUTPUT_LIMIT);
    expect(out.content).toContain('En EUR: entradas 0,00 EUR, salidas -400,00 EUR.');
    expect(out.content).toContain('No pude leer la hucha EUR 1 de CaixaBank.');
    const shown = out.content.split('\n').filter((l) => l.startsWith('2026-12-')).length;
    expect(shown).toBeGreaterThan(0);
    expect(out.content).toContain(`…y ${400 - shown} movimientos más que no caben aquí: pide un periodo más corto o una sola cuenta.`);
    expect(out.content).not.toContain('(recortado)');
  });

  it('banco_cuentas too long to show whole keeps its notes', async () => {
    const accounts = Array.from({ length: 300 }, (_, i) => ({
      uid: `uid-${i}`,
      name: 'Ana Titular Pérez',
      account_id: { iban: `ES00000000000000${String(i).padStart(8, '0')}` },
      currency: 'EUR',
      cash_account_type: 'CACC',
    }));
    const s = await connected({
      'POST /sessions': { status: 200, json: { ...SESSION, accounts } },
      'GET /accounts/uid-7/balances': { status: 400, json: { error: 'ASPSP_ERROR' } },
    });
    const out = await run(s, 'banco_cuentas');
    expect(out.content.length).toBeLessThanOrEqual(TOOL_OUTPUT_LIMIT);
    expect(out.content).toContain('No pude leer la cuenta EUR ···0007 de CaixaBank.');
    expect(out.content).toMatch(/…y \d+ líneas más que no caben aquí\./);
    expect(out.content).not.toContain('Titular');
  });

  it('banco_cuentas: every current account, savings with money, and how many are empty', async () => {
    const s = await connected();
    const out = await run(s, 'banco_cuentas');
    expect(out).toEqual({
      content: ['CaixaBank:', '- cuenta EUR ···5678: 1234,56 EUR (saldo contable al cierre, 2026-12-10)', '- y 1 hucha vacía'].join('\n'),
      isError: false,
    });
  });

  it('one account the bank fails on does not cost the others', async () => {
    const s = await connected({ 'GET /accounts/uid-sv/balances': { status: 400, json: { error: 'ASPSP_ERROR' } } });
    const out = await run(s, 'banco_cuentas');
    expect(out.isError).toBe(false);
    expect(out.content).toContain('- cuenta EUR ···5678: 1234,56 EUR');
    expect(out.content).toContain('No pude leer la hucha EUR 1 de CaixaBank.');
    expect(out.content).not.toContain('hucha vacía');
  });

  it('a consent that is gone turns the bank failing, only at the version read', async () => {
    const s = await connected({ 'GET /accounts/uid-cc/balances': { status: 401, json: {} } });
    const out = await run(s, 'banco_cuentas');
    expect(out).toEqual({ content: 'CaixaBank: el permiso ha caducado, renuévalo en Conexiones; no está en estas cifras.', isError: true });
    expect(s.statuses).toEqual([{ id: 'b1', version: NOW.toISOString(), status: 'failing' }]);
  });

  it('a session Enable Banking no longer authorises is a consent gone, before any account is read', async () => {
    const s = await connected({ 'GET /sessions/sess-0001': { status: 200, json: { status: 'REVOKED', access: { valid_until: '2027-06-09T10:00:00Z' } } } });
    const out = await run(s, 'banco_movimientos', { desde: '2026-12-01' });
    expect(out.content).toBe('CaixaBank: el permiso ha caducado, renuévalo en Conexiones; no está en estas cifras.');
    expect(s.rows[0]!.status).toBe('failing');
    expect(s.calls.some((c) => c.path.startsWith('/accounts/'))).toBe(false);
  });

  it('a consent past its date is gone without asking anyone', async () => {
    const s = await connected();
    clock.now = Date.parse('2027-06-10T00:00:00Z');
    expect((await run(s, 'banco_cuentas')).content).toBe('CaixaBank: el permiso ha caducado, renuévalo en Conexiones; no está en estas cifras.');
    expect(s.calls).toEqual([]);
  });

  it('a bank that allows no more reads today says so and stays as it was', async () => {
    const s = await connected({ 'GET /accounts/uid-cc/transactions': { status: 429, json: {} } });
    const out = await run(s, 'banco_movimientos', { desde: '2026-12-01' });
    expect(out.content).toContain('CaixaBank no deja más consultas automáticas hoy.');
    expect(s.statuses).toEqual([]);
    expect(s.rows[0]!.status).toBe('ok');
  });

  it('a second read within the hour asks nothing; balances are asked again after it', async () => {
    const s = await connected();
    const first = await run(s, 'banco_cuentas');
    const asked = s.calls.length;
    expect(asked).toBeGreaterThan(0);
    clock.now += HOUR - 60_000;
    expect(await run(s, 'banco_cuentas')).toEqual(first);
    expect(s.calls.length).toBe(asked);
    clock.now += 2 * 60_000;
    await run(s, 'banco_cuentas');
    expect(s.calls.length).toBeGreaterThan(asked);
  });

  it('a closed month is kept a day, the current one an hour', async () => {
    const s = await connected();
    await run(s, 'banco_movimientos', { desde: '2026-11-01', hasta: '2026-11-30' });
    await run(s, 'banco_movimientos', { desde: '2026-12-01' });
    s.calls.length = 0;
    clock.now += 2 * HOUR;
    await run(s, 'banco_movimientos', { desde: '2026-11-03', hasta: '2026-11-20' });
    expect(s.calls).toEqual([]);
    await run(s, 'banco_movimientos', { desde: '2026-12-01' });
    expect(s.calls.filter((c) => c.path.endsWith('/transactions')).map((c) => c.url.searchParams.get('date_from'))).toContain('2026-12-01');
    s.calls.length = 0;
    clock.now += 23 * HOUR;
    await run(s, 'banco_movimientos', { desde: '2026-11-01', hasta: '2026-11-30' });
    expect(s.calls.some((c) => c.path.endsWith('/transactions'))).toBe(true);
  });

  it('a 2xx it cannot read is an account it could not read, never «no movements», and nothing of it is kept', async () => {
    let odd = true;
    const s = await connected({
      'GET /accounts/uid-cc/transactions': (url) => (odd ? { status: 200, json: { unexpected: true } } : defaultAnswer('GET', url)),
      'GET /accounts/uid-cc/balances': (url) => (odd ? { status: 200, json: 'nope' } : defaultAnswer('GET', url)),
    });
    const moves = await run(s, 'banco_movimientos', { desde: '2026-12-01', cuenta: '5678' });
    expect(moves).toEqual({ content: 'No pude leer la cuenta EUR ···5678 de CaixaBank.', isError: true });
    expect((await run(s, 'banco_cuentas')).content).toContain('No pude leer la cuenta EUR ···5678 de CaixaBank.');
    odd = false;
    s.calls.length = 0;
    expect((await run(s, 'banco_movimientos', { desde: '2026-12-01' })).content).toContain('Supermercado Ficticio');
    expect((await run(s, 'banco_cuentas')).content).toContain('1234,56 EUR');
    expect(s.calls.some((c) => c.path === '/accounts/uid-cc/transactions')).toBe(true);
  });

  it('banco_movimientos: an amount it cannot read is said and left out of the totals; one without a date is counted; one going no known way is neither in nor out', async () => {
    const tx = (over: Record<string, unknown>) => ({ transaction_amount: { currency: 'EUR', amount: '10.00' }, credit_debit_indicator: 'DBIT', creditor: { name: 'Tienda' }, status: 'BOOK', booking_date: '2026-12-03', ...over });
    const s = await connected({
      'GET /accounts/uid-cc/transactions': {
        status: 200,
        json: {
          transactions: [
            tx({}),
            tx({ transaction_amount: { currency: 'EUR' }, booking_date: '2026-12-04' }),
            tx({ booking_date: null }),
            tx({ booking_date: null, value_date: null }),
            tx({ credit_debit_indicator: 'XXXX', booking_date: '2026-12-05', debtor: { name: 'Ana Titular Pérez' } }),
          ],
        },
      },
    });
    const out = await run(s, 'banco_movimientos', { desde: '2026-12-01' });
    expect(out.isError).toBe(false);
    expect(out.content).toContain('2026-12-04 · importe desconocido EUR · Tienda');
    expect(out.content).toContain('2026-12-05 · 10,00 EUR, sin saber si entra o sale');
    expect(out.content).not.toContain('Titular');
    expect(out.content).toContain('En EUR: entradas 0,00 EUR, salidas -10,00 EUR.');
    expect(out.content).toContain('2 movimientos sin fecha no se muestran.');
    expect(out.content).toContain('1 movimiento sin saber si entra o sale no cuenta en los totales.');
    // Kept as read: the same answer from what is kept.
    s.calls.length = 0;
    expect(await run(s, 'banco_movimientos', { desde: '2026-12-01' })).toEqual(out);
    expect(s.calls).toEqual([]);
  });

  it('say the banks are not available while our Enable Banking app is missing', async () => {
    const s = await connected();
    s.banks.client = async () => {
      throw new NotConfigured('banco');
    };
    expect(await run(s, 'banco_cuentas')).toEqual({ content: 'Los bancos no están disponibles ahora mismo. Prueba más tarde.', isError: true });
  });
});

describe('a consent about to expire', () => {
  const bank = (validUntil: string, over: Partial<Bank> = {}): Bank & { orgId: string } => ({
    orgId: ORG,
    id: 'b1',
    name: 'CaixaBank',
    status: 'ok',
    version: 'v1',
    validUntil,
    accounts: [],
    connectedBy: 'ana',
    ...over,
  });

  it('warns of a bank whose consent ends within seven days, not one already over or further off', async () => {
    const { store } = memoryStore([
      bank('2026-12-17T10:00:00.000Z'),
      bank('2026-12-19T10:00:00.000Z', { id: 'b2', name: 'Revolut' }),
      bank('2026-12-10T10:00:00.000Z', { id: 'b3', name: 'imagin' }),
    ]);
    const queued: Notice[] = [];
    expect(await warnExpiringBanks({ store, notices: { queueNotice: async (n) => (queued.push(n), true) } }, NOW)).toEqual({ warned: 1, expired: 1 });
    expect(queued.map((n) => n.key)).toEqual(['bank-expiry:b1:2026-12-17']);
  });

  it('warns whoever connected it once per expiry, by day, opening the bank in Conexiones', async () => {
    const { store } = memoryStore([bank('2027-03-12T10:00:00.000Z')]);
    const queued: Notice[] = [];
    const keys = new Set<string>();
    const notices = { queueNotice: async (n: Notice) => (keys.has(`${n.userId}/${n.key}`) ? false : (keys.add(`${n.userId}/${n.key}`), queued.push(n), true)) };
    const at = new Date('2027-03-06T09:30:00Z');
    expect(await warnExpiringBanks({ store, notices }, at)).toEqual({ warned: 1, expired: 0 });
    expect(await warnExpiringBanks({ store, notices }, new Date(at.getTime() + 60_000))).toEqual({ warned: 0, expired: 0 });
    expect(queued).toEqual([
      {
        userId: 'ana',
        orgId: ORG,
        title: 'Jaime',
        body: 'Tu permiso con CaixaBank caduca el 12 de marzo. Renuévalo para que tus agentes sigan viendo tus movimientos.',
        route: '/empresa/conexiones/banco',
        key: 'bank-expiry:b1:2027-03-12',
      },
    ]);
  });

  it('waits for the day, and marks failing a bank whose consent is over', async () => {
    const { store, statuses } = memoryStore([bank('2027-03-12T10:00:00.000Z'), bank('2027-03-01T10:00:00.000Z', { id: 'b2', name: 'Revolut' })]);
    const queued: Notice[] = [];
    const notices = { queueNotice: async (n: Notice) => (queued.push(n), true) };
    // 02:00 in Madrid: no push in the night.
    expect(await warnExpiringBanks({ store, notices }, new Date('2027-03-06T01:00:00Z'))).toEqual({ warned: 0, expired: 1 });
    expect(queued).toEqual([]);
    expect(statuses).toEqual([{ id: 'b2', version: 'v1', status: 'failing' }]);
  });

  it('goes to every owner when whoever connected it is no longer one', async () => {
    const { store } = memoryStore([bank('2027-03-12T10:00:00.000Z', { connectedBy: 'bea' })]);
    const queued: Notice[] = [];
    await warnExpiringBanks({ store, notices: { queueNotice: async (n) => (queued.push(n), true) } }, new Date('2027-03-06T09:30:00Z'));
    expect(queued.map((n) => n.userId)).toEqual(['ana', 'carla']);
  });
});
