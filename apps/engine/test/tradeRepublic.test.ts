import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TradeRepublic, TrSessionGone, type TrCookies, type WebSocketLike } from '../src/tradeRepublic';

// Every fixture is invented data in the shapes Trade Republic answered with on 2026-12-11.
const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/finance/${n}.json`, import.meta.url), 'utf8'));
const T0 = Date.parse('2026-12-11T10:00:00Z');
const MIN = 60_000;
const VERSION_URL = 'https://app.traderepublic.com/app-version.txt';

type Answer = { status?: number; json?: unknown; cookies?: string[] };
type Call = { url: string; method: string; headers: Record<string, string>; body: string };

/** A fetch that answers app-version.txt by itself and every other call from `answers`, in order. */
function fakeFetch(answers: Answer[], version = '2.9999.1\n') {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    if (String(url) === VERSION_URL) {
      calls.push({ url: String(url), method: 'GET', headers: {}, body: '' });
      return new Response(version, { status: 200 });
    }
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, body: String(init.body ?? '') });
    const a = answers.shift() ?? { json: {} };
    return new Response(JSON.stringify(a.json ?? {}), { status: a.status ?? 200, headers: (a.cookies ?? []).map((c): [string, string] => ['Set-Cookie', c]) });
  }) as unknown as typeof fetch;
  const api = () => calls.filter((c) => c.url !== VERSION_URL);
  return { f, calls, api };
}

type Reply = { A: unknown } | { E: unknown } | null;

/** A socket that replays the protocol: `connected` after `connect`, and for each `sub` what `reply` gives (null: silence). */
class FakeSocket implements WebSocketLike {
  sent: string[] = [];
  closed = false;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  constructor(
    readonly url: string,
    readonly headers: Record<string, string>,
    private readonly reply: (sub: Record<string, unknown>) => Reply,
  ) {
    setTimeout(() => this.onopen?.({}), 0);
  }
  private emit(data: string) {
    setTimeout(() => {
      if (!this.closed) this.onmessage?.({ data });
    }, 0);
  }
  send(data: string) {
    this.sent.push(data);
    if (data.startsWith('connect 31 ')) return this.emit('connected');
    const m = /^sub (\d+) (.*)$/.exec(data);
    if (!m) return;
    const r = this.reply(JSON.parse(m[2] as string));
    if (r === null) return;
    if ('A' in r) {
      this.emit(`${m[1]} A ${JSON.stringify(r.A)}`);
      this.emit(`${m[1]} D =1\t-2\t+3`);
    } else {
      this.emit(`${m[1]} E ${JSON.stringify(r.E)}`);
    }
  }
  close() {
    this.closed = true;
    setTimeout(() => this.onclose?.({}), 0);
  }
}

function fakeSockets(reply: (sub: Record<string, unknown>) => Reply) {
  const sockets: FakeSocket[] = [];
  const socket = (url: string, headers: Record<string, string>) => {
    const s = new FakeSocket(url, headers, reply);
    sockets.push(s);
    return s;
  };
  return { socket, sockets };
}

const noSocket = () => {
  throw new Error('no socket expected');
};

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64');
const CLAIMS = { act: { acc: { owner: { default: { sec: ['SEC-0001'] } } } } };

/** A logged-in jar, its session issued `ageMin` minutes before T0. */
const jar = (ageMin = 1, claims: unknown = CLAIMS): TrCookies => ({
  tr_session: 'sess-old',
  tr_refresh: 'refresh-1',
  tr_claims: b64(claims),
  tr_device: 'dev-cookie',
  '@deviceId': 'device-abc',
  '@sessionAt': String(T0 - ageMin * MIN),
});

const portfolioReplies = (sub: Record<string, unknown>): Reply => {
  if (sub.type === 'compactPortfolioByType') return { A: fx('tr-portfolio') };
  if (sub.type === 'ticker') {
    const t = (fx('tr-tickers') as Record<string, unknown>)[sub.id as string];
    return t ? { A: t } : { E: { errors: [{ errorCode: 'NOT_FOUND' }] } };
  }
  return null;
};

const decodeInfo = (h: Record<string, string>) => JSON.parse(Buffer.from(h['x-tr-device-info'] as string, 'base64').toString());

describe('TradeRepublic login', () => {
  it('startLogin posts phone and PIN with the web headers and keeps the deviceId with the cookies', async () => {
    const { f, api } = fakeFetch([{ json: fx('tr-login'), cookies: ['AWSALB=lb-1; Path=/', 'JSESSIONID=js-1; Path=/; HttpOnly'] }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    const r = await tr.startLogin({ phone: '+34600000000', pin: '1234', deviceId: 'device-abc' });

    expect(r).toEqual({ processId: 'proc-0001', cookies: { AWSALB: 'lb-1', JSESSIONID: 'js-1', '@deviceId': 'device-abc' } });
    const call = api()[0] as Call;
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.traderepublic.com/api/v2/auth/web/login');
    expect(JSON.parse(call.body)).toEqual({ phoneNumber: '+34600000000', pin: '1234' });
    expect(call.headers).toMatchObject({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Origin: 'https://app.traderepublic.com',
      'x-tr-platform': 'web',
      'x-tr-app-version': '2.9999.1',
    });
    expect(call.headers['User-Agent']).toMatch(/Firefox\//);
    expect(decodeInfo(call.headers)).toMatchObject({
      stableDeviceId: 'device-abc',
      browser: 'Firefox',
      timezone: 'Europe/Madrid',
      timezoneOffset: -60,
      preferredLanguages: ['es'],
    });
  });

  it('fails without the body or the status when the login is refused', async () => {
    const { f } = fakeFetch([{ status: 400, json: { errors: [{ errorCode: 'VALIDATION_ERROR', meta: { phoneNumber: '+34600000000' } }] } }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    const err = await tr.startLogin({ phone: '+34600000000', pin: '1234', deviceId: 'd' }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe('Trade Republic login failed: 400');
  });

  it('fetches the app version once a day', async () => {
    let now = T0;
    const { f, calls } = fakeFetch([{ json: fx('tr-login') }, { json: fx('tr-login') }, { json: fx('tr-login') }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => now });
    const p = { phone: '+34600000000', pin: '1234', deviceId: 'd' };
    await tr.startLogin(p);
    now += 23 * 60 * MIN;
    await tr.startLogin(p);
    expect(calls.filter((c) => c.url === VERSION_URL)).toHaveLength(1);
    now += 2 * 60 * MIN;
    await tr.startLogin(p);
    expect(calls.filter((c) => c.url === VERSION_URL)).toHaveLength(2);
  });

  it('pollLogin waits while pending, then returns the session cookies', async () => {
    const { f, api } = fakeFetch([
      { json: { status: 'PENDING' } },
      {
        json: { status: 'CONFIRMED' },
        cookies: ['tr_session=sess-1; Path=/; Max-Age=290', 'tr_refresh=refresh-1; Path=/', 'tr_claims=claims-1; Path=/', 'tr_device=dev-1; Path=/'],
      },
    ]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    const start: TrCookies = { AWSALB: 'lb-1', '@deviceId': 'device-abc' };

    expect(await tr.pollLogin('proc-0001', start)).toBe('waiting');
    const done = await tr.pollLogin('proc-0001', start);

    expect(done).toEqual({
      cookies: {
        AWSALB: 'lb-1',
        tr_session: 'sess-1',
        tr_refresh: 'refresh-1',
        tr_claims: 'claims-1',
        tr_device: 'dev-1',
        '@deviceId': 'device-abc',
        '@sessionAt': String(T0),
      },
    });
    const call = api()[0] as Call;
    expect(call.url).toBe('https://api.traderepublic.com/api/v2/auth/web/login/processes/proc-0001');
    expect(call.headers.Cookie).toBe('AWSALB=lb-1');
    expect(decodeInfo(call.headers).stableDeviceId).toBe('device-abc');
    expect(start).toEqual({ AWSALB: 'lb-1', '@deviceId': 'device-abc' });
  });

  it('pollLogin CONFIRMED without tr_session and tr_refresh fails', async () => {
    const { f } = fakeFetch([{ json: { status: 'CONFIRMED' }, cookies: ['tr_session=sess-1; Path=/'] }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    await expect(tr.pollLogin('proc-0001', { '@deviceId': 'd' })).rejects.toThrow('Trade Republic login gave no session');
  });

  it('pollLogin answers expired on 410', async () => {
    const { f } = fakeFetch([{ status: 410, json: { errors: [{ errorCode: 'PROCESS_EXPIRED' }] } }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    expect(await tr.pollLogin('proc-0001', { '@deviceId': 'd' })).toBe('expired');
  });
});

describe('TradeRepublic session', () => {
  it('refresh keeps tr_refresh, replaces tr_session and records when', async () => {
    const { f, api } = fakeFetch([{ cookies: ['tr_session=sess-new; Path=/; Max-Age=290'] }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    const out = await tr.refresh(jar(10));

    expect(out).toEqual({ ...jar(10), tr_session: 'sess-new', '@sessionAt': String(T0) });
    const call = api()[0] as Call;
    expect(call.url).toBe('https://api.traderepublic.com/api/v1/auth/web/session');
    expect(call.method).toBe('GET');
    expect(call.headers.Cookie).toBe(`tr_session=sess-old; tr_refresh=refresh-1; tr_claims=${jar().tr_claims}; tr_device=dev-cookie`);
    expect(call.headers['x-tr-platform']).toBe('web');
  });

  it('refresh answering 200 without a new tr_session fails instead of passing the old one off as fresh', async () => {
    const { f } = fakeFetch([{ cookies: ['AWSALB=lb-2'] }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    await expect(tr.refresh(jar(10))).rejects.toThrow('Trade Republic refresh gave no session');
  });

  it('a Set-Cookie with Max-Age<=0 or a past Expires removes the cookie', async () => {
    const { f } = fakeFetch([
      {
        cookies: [
          'tr_session=sess-new; Path=/; Max-Age=290',
          'tr_device=x; Path=/; Max-Age=-1',
          'AWSALB=x; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
          'KEEP=yes; Path=/; Expires=Fri, 01 Jan 2100 00:00:00 GMT',
        ],
      },
    ]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    const out = await tr.refresh({ ...jar(10), AWSALB: 'lb-1' });
    expect(out.tr_device).toBeUndefined();
    expect(out.AWSALB).toBeUndefined();
    expect(out.KEEP).toBe('yes');
    expect(out.tr_session).toBe('sess-new');
  });

  it('a jar without @deviceId fails clearly before calling Trade Republic', async () => {
    const { f, api } = fakeFetch([{ cookies: ['tr_session=sess-new'] }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    const { '@deviceId': _, ...noDevice } = jar(10);
    await expect(tr.refresh(noDevice)).rejects.toThrow('Trade Republic cookies carry no device id');
    await expect(tr.pollLogin('proc-0001', {})).rejects.toThrow('Trade Republic cookies carry no device id');
    expect(api()).toHaveLength(0);
  });

  it('refresh answering 401 is TrSessionGone', async () => {
    const { f } = fakeFetch([{ status: 401, json: {} }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    const err = await tr.refresh(jar(10)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TrSessionGone);
    expect((err as Error).name).toBe('TrSessionGone');
  });

  it('fresh refreshes only a session older than four minutes, or one with no issue time', async () => {
    const { f, api } = fakeFetch([{ cookies: ['tr_session=sess-new'] }, { cookies: ['tr_session=sess-new2'] }]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });

    const young = jar(3);
    expect(await tr.fresh(young)).toBe(young);
    expect(api()).toHaveLength(0);

    expect((await tr.fresh(jar(5))).tr_session).toBe('sess-new');
    const { '@sessionAt': _, ...untimed } = jar();
    expect((await tr.fresh(untimed)).tr_session).toBe('sess-new2');
    expect(api()).toHaveLength(2);
  });
});

describe('TradeRepublic reads', () => {
  it('portfolio sends secAccNo and maps both categories with their prices', async () => {
    const { f } = fakeFetch([]);
    const { socket, sockets } = fakeSockets(portfolioReplies);
    const tr = new TradeRepublic(f, socket, { now: () => T0 });

    const ps = await tr.portfolio(jar());

    expect(ps).toEqual([
      { isin: 'XX0000000001', name: 'Ejemplo World ETF', kind: 'stock', shares: 12.5, averagePrice: 80.5, price: 100, value: 1250, currency: 'EUR' },
      { isin: 'XX0000000002', name: 'XX0000000002', kind: 'stock', shares: 3, averagePrice: 150, price: null, value: null, currency: 'EUR' },
      { isin: 'XX0000000009', name: 'Moneda Inventada', kind: 'crypto', shares: 0.0125, averagePrice: 30000, price: 40000, value: 500, currency: 'EUR' },
    ]);
    const s = sockets[0] as FakeSocket;
    expect(sockets).toHaveLength(1);
    expect(s.url).toBe('wss://api.traderepublic.com');
    expect(s.headers.Cookie).toBe(`tr_session=sess-old; tr_refresh=refresh-1; tr_claims=${jar().tr_claims}; tr_device=dev-cookie`);
    expect(s.headers.Origin).toBe('https://app.traderepublic.com');
    expect(JSON.parse((s.sent[0] as string).slice('connect 31 '.length))).toEqual({
      locale: 'es',
      platformId: 'webtrading',
      platformVersion: 'firefox - 138.0',
      clientId: 'app.traderepublic.com',
      clientVersion: '2.9999.1',
    });
    const subs = s.sent.filter((m) => m.startsWith('sub ')).map((m) => JSON.parse(m.split(' ').slice(2).join(' ')));
    expect(subs).toEqual([
      { type: 'compactPortfolioByType', secAccNo: 'SEC-0001' },
      { type: 'ticker', id: 'XX0000000001.LSX' },
      { type: 'ticker', id: 'XX0000000002.LSX' },
      { type: 'ticker', id: 'XX0000000009.BHS' },
    ]);
    expect(s.sent).toContain('unsub 1');
    expect(s.closed).toBe(true);
  });

  it('a ticker that never answers leaves its price null', async () => {
    const { f } = fakeFetch([]);
    const { socket, sockets } = fakeSockets((sub) => (sub.type === 'ticker' && sub.id === 'XX0000000009.BHS' ? null : portfolioReplies(sub)));
    const tr = new TradeRepublic(f, socket, { now: () => T0, readTimeoutMs: 30 });
    const ps = await tr.portfolio(jar());
    expect(ps.find((p) => p.isin === 'XX0000000009')).toMatchObject({ price: null, value: null });
    expect(ps.find((p) => p.isin === 'XX0000000001')).toMatchObject({ price: 100, value: 1250 });
    expect((sockets[0] as FakeSocket).closed).toBe(true);
  });

  it('takes secAccNo from a JWT-shaped tr_claims and from grant when act has none', async () => {
    const { f } = fakeFetch([]);
    const { socket, sockets } = fakeSockets(portfolioReplies);
    const tr = new TradeRepublic(f, socket, { now: () => T0 });
    const payload = Buffer.from(JSON.stringify({ grant: { acc: [{ aas: [{ sec: ['SEC-0002'] }] }] } })).toString('base64url');
    await tr.portfolio({ ...jar(), tr_claims: `eyJhbGciOiJub25lIn0.${payload}.sig` });
    expect((sockets[0] as FakeSocket).sent.find((m) => m.startsWith('sub 1 '))).toBe('sub 1 {"type":"compactPortfolioByType","secAccNo":"SEC-0002"}');
  });

  it('refuses to read the portfolio without a securities account (it would come back empty)', async () => {
    const { f } = fakeFetch([]);
    const { socket, sockets } = fakeSockets(portfolioReplies);
    const tr = new TradeRepublic(f, socket, { now: () => T0 });
    await expect(tr.portfolio(jar(1, { act: {} }))).rejects.toThrow('Trade Republic claims name no securities account');
    expect(sockets).toHaveLength(0);
  });

  it('a jar without tr_claims is TrSessionGone', async () => {
    const { f } = fakeFetch([]);
    const tr = new TradeRepublic(f, noSocket, { now: () => T0 });
    const { tr_claims: _, ...noClaims } = jar();
    await expect(tr.portfolio(noClaims)).rejects.toBeInstanceOf(TrSessionGone);
  });

  it('portfolio fails when the portfolio read errors', async () => {
    const { f } = fakeFetch([]);
    const { socket, sockets } = fakeSockets(() => ({ E: { errors: [{ errorCode: 'AUTHENTICATION_ERROR' }] } }));
    const tr = new TradeRepublic(f, socket, { now: () => T0 });
    await expect(tr.portfolio(jar())).rejects.toThrow('Trade Republic portfolio read failed');
    expect((sockets[0] as FakeSocket).closed).toBe(true);
  });

  it('a position without averageBuyIn fails the read rather than inventing a zero cost', async () => {
    const { f } = fakeFetch([]);
    const broken = { categories: [{ categoryType: 'stocksAndETFs', positions: [{ isin: 'XX0000000001', netSize: '1' }] }] };
    const { socket } = fakeSockets((sub) => (sub.type === 'compactPortfolioByType' ? { A: broken } : portfolioReplies(sub)));
    const tr = new TradeRepublic(f, socket, { now: () => T0 });
    await expect(tr.portfolio(jar())).rejects.toThrow('Trade Republic position without averageBuyIn');
  });

  it('a cash account without an amount fails the read rather than inventing a zero', async () => {
    const { f } = fakeFetch([]);
    const { socket } = fakeSockets((sub) => (sub.type === 'cash' ? { A: [{ accountNumber: '0', currencyId: 'EUR' }] } : null));
    const tr = new TradeRepublic(f, socket, { now: () => T0 });
    await expect(tr.cash(jar())).rejects.toThrow('Trade Republic cash without amount');
  });

  it('transactions fail when the page cap is hit with history still left', async () => {
    const { f } = fakeFetch([]);
    let n = 0;
    const page = () => ({
      items: [{ id: `tx-${++n}`, timestamp: '2026-12-09T08:15:00.000+0000', title: 't', amount: { currency: 'EUR', value: -1 }, status: 'EXECUTED', eventType: 'X' }],
      cursors: { after: `c-${n}` },
    });
    const { socket, sockets } = fakeSockets((sub) => (sub.type === 'timelineTransactions' ? { A: page() } : null));
    const tr = new TradeRepublic(f, socket, { now: () => T0, maxTimelinePages: 3 });
    await expect(tr.transactions(jar(), '2026-01-01')).rejects.toThrow('Trade Republic transactions go past 3 pages');
    expect((sockets[0] as FakeSocket).sent.filter((m) => m.startsWith('sub '))).toHaveLength(3);
  });

  it('cash maps the accounts', async () => {
    const { f } = fakeFetch([]);
    const { socket, sockets } = fakeSockets((sub) => (sub.type === 'cash' ? { A: fx('tr-cash') } : null));
    const tr = new TradeRepublic(f, socket, { now: () => T0 });
    expect(await tr.cash(jar())).toEqual([{ amount: 1234.56, currency: 'EUR' }]);
    expect((sockets[0] as FakeSocket).sent).toContain('sub 1 {"type":"cash"}');
  });

  it('transactions pages back until an item is older than since, dated in Madrid', async () => {
    const { f } = fakeFetch([]);
    const { socket, sockets } = fakeSockets((sub) => {
      if (sub.type !== 'timelineTransactions') return null;
      if (sub.after === undefined) return { A: fx('tr-timeline-1') };
      if (sub.after === 'c-1') return { A: fx('tr-timeline-2') };
      return { E: { errors: [{ errorCode: 'UNEXPECTED_PAGE' }] } };
    });
    const tr = new TradeRepublic(f, socket, { now: () => T0 });

    const txs = await tr.transactions(jar(), '2026-11-20');

    expect(txs).toEqual([
      { id: 'tx-0004', date: '2026-12-09', title: 'Ejemplo World ETF', subtitle: 'Plan de inversión ejecutado', amount: -100, currency: 'EUR', status: 'EXECUTED', eventType: 'SAVINGS_PLAN_EXECUTED' },
      { id: 'tx-0003', date: '2026-12-02', title: 'Juan Ejemplo', subtitle: null, amount: 500, currency: 'EUR', status: 'EXECUTED', eventType: 'INCOMING_TRANSFER' },
      { id: 'tx-0002', date: '2026-11-28', title: 'Moneda Inventada', subtitle: 'Compra', amount: -375.5, currency: 'EUR', status: 'EXECUTED', eventType: 'TRADE_INVOICE' },
    ]);
    const subs = (sockets[0] as FakeSocket).sent.filter((m) => m.startsWith('sub '));
    expect(subs).toEqual(['sub 1 {"type":"timelineTransactions"}', 'sub 2 {"type":"timelineTransactions","after":"c-1"}']);
    expect(sockets).toHaveLength(1);
  });

  it('a socket that closes before connecting fails the read', async () => {
    const { f } = fakeFetch([]);
    const socket = (): WebSocketLike => {
      const s: WebSocketLike = { send: () => {}, close: () => {}, onopen: null, onmessage: null, onerror: null, onclose: null };
      setTimeout(() => {
        s.onerror?.({});
        s.onclose?.({});
      }, 0);
      return s;
    };
    const tr = new TradeRepublic(f, socket, { now: () => T0 });
    await expect(tr.cash(jar())).rejects.toThrow('Trade Republic socket closed');
  });
});
