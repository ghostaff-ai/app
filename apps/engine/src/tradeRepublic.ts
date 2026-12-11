// Trade Republic: the client only (routes and tools live elsewhere). Read-only:
// nothing here places an order or moves money. Trade Republic has no official
// API; this speaks its web app's private one as it was measured on 2026-12-11
// (docs/plans/ongoing/personal-finance.md, «Spike results»): a v2 web login the
// person approves in the Trade Republic app, session cookies refreshed with
// `tr_refresh`, and reads over its websocket.
//
// Cookies. `TrCookies` is the whole state a caller keeps (in the vault): the
// cookie jar plus two entries of ours whose names start with `@`, which no
// cookie name can, and which are never sent to Trade Republic:
//   `@deviceId`  — the stable device id the login was made with (every call sends it in `x-tr-device-info`);
//   `@sessionAt` — when `tr_session` was issued (ms since the epoch); it lives about five minutes.
//
// Freshness. The reads never refresh by themselves: a caller runs
// `const c = await tr.fresh(stored)` first, persists `c` when it is not the
// same object it passed (`c !== stored`), then reads with `c`. `fresh`
// refreshes only when the session is older than four minutes or its issue time
// is unknown. `refresh` answering 401 means `tr_refresh` is gone (it lasts about
// 24 h from the login): `TrSessionGone`, the person has to approve a new login.
//
// Never logs; never puts a cookie, phone, PIN or claim in an error message.

const API = 'https://api.traderepublic.com';
const WS_URL = 'wss://api.traderepublic.com';
const ORIGIN = 'https://app.traderepublic.com';
const VERSION_URL = `${ORIGIN}/app-version.txt`;
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:138.0) Gecko/20100101 Firefox/138.0';
const TIMEZONE = 'Europe/Madrid';
const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_FRESH_MS = 4 * 60 * 1000;
const READ_TIMEOUT_MS = 15_000;
const MAX_TIMELINE_PAGES = 100;

const DEVICE_ID = '@deviceId';
const SESSION_AT = '@sessionAt';

/** The cookie jar by name, plus `@deviceId` and `@sessionAt` (see the header comment). */
export type TrCookies = Record<string, string>;

export interface TrPosition {
  isin: string;
  /** Trade Republic's name for it, or the ISIN when it gives none. */
  name: string;
  kind: 'stock' | 'crypto';
  shares: number;
  averagePrice: number;
  /** Last price on LS Exchange (stocks, ETFs) or BHS (crypto); null when the ticker did not answer. */
  price: number | null;
  /** shares × price, to the cent; null without a price. */
  value: number | null;
  currency: 'EUR';
}

export interface TrTransaction {
  id: string;
  /** YYYY-MM-DD in Madrid. */
  date: string;
  title: string;
  subtitle: string | null;
  /** Signed: negative when money leaves the account. */
  amount: number;
  currency: string;
  status: string;
  eventType: string;
}

/** The part of a WebSocket this client uses; Node 22's own `WebSocket` is one. */
export interface WebSocketLike {
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
}

export type TrSocketFactory = (url: string, headers: Record<string, string>) => WebSocketLike;

/**
 * Node's own WebSocket (undici), which takes request headers (the cookies) as `{ headers }`.
 * @types/node only declares the browser's `protocols` argument, hence the cast.
 */
export const nodeSocket: TrSocketFactory = (url, headers) =>
  new WebSocket(url, { headers } as unknown as string[]) as unknown as WebSocketLike;

/** `tr_refresh` is gone or no longer valid: the person has to approve a new login in the Trade Republic app. */
export class TrSessionGone extends Error {
  constructor() {
    super('Trade Republic session is gone');
    this.name = 'TrSessionGone';
  }
}

export interface TradeRepublicOptions {
  now?: () => number;
  /** How long one websocket read waits for its answer. */
  readTimeoutMs?: number;
  /** Most timeline pages `transactions` reads before it gives up (with an error, never a partial list). */
  maxTimelinePages?: number;
}

function cookieHeader(jar: TrCookies): string {
  return Object.entries(jar)
    .filter(([k]) => !k.startsWith('@'))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

/** True when a Set-Cookie's attributes end the cookie now: `Max-Age` <= 0, or an `Expires` in the past. */
function expired(attrs: string[], now: number): boolean {
  let maxAge: number | null = null;
  let expires: number | null = null;
  for (const a of attrs) {
    const eq = a.indexOf('=');
    if (eq < 0) continue;
    const key = a.slice(0, eq).trim().toLowerCase();
    const val = a.slice(eq + 1).trim();
    if (key === 'max-age' && /^-?\d+$/.test(val)) maxAge = Number(val);
    if (key === 'expires') expires = Date.parse(val);
  }
  // As in RFC 6265: Max-Age wins over Expires.
  if (maxAge !== null) return maxAge <= 0;
  return expires !== null && !Number.isNaN(expires) && expires <= now;
}

/** A new jar: `jar` with each Set-Cookie applied by name (an empty value or an ended cookie removes it). */
function mergeCookies(jar: TrCookies, setCookies: string[], now: number): TrCookies {
  const out = { ...jar };
  for (const c of setCookies) {
    const [pair = '', ...attrs] = c.split(';');
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!name || name.startsWith('@')) continue;
    if (value === '' || expired(attrs, now)) delete out[name];
    else out[name] = value;
  }
  return out;
}

/** The names a response's Set-Cookie headers give a live value to. */
function setNames(setCookies: string[], now: number): Set<string> {
  return new Set(Object.keys(mergeCookies({}, setCookies, now)));
}

/** Minutes east of UTC with the sign `Date#getTimezoneOffset` uses (Madrid in winter: -60). */
function madridOffset(at: number): number {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(part ?? '');
  if (!m) return 0;
  const east = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '+' ? -east : east;
}

const madridDate = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

function deviceInfo(deviceId: string, now: number): string {
  const info = {
    stableDeviceId: deviceId,
    model: 'Apple Macintosh',
    browser: 'Firefox',
    browserVersion: '138.0',
    os: 'Mac OS',
    osVersion: '10.15',
    timezone: TIMEZONE,
    timezoneOffset: madridOffset(now),
    screen: '2560x1440x24',
    preferredLanguages: ['es'],
    numberOfCores: 4,
  };
  return Buffer.from(JSON.stringify(info)).toString('base64');
}

/** The securities account number in `tr_claims` (base64 JSON, or a JWT whose payload is). */
function secAccNo(jar: TrCookies): string {
  const raw = jar.tr_claims;
  if (!raw) throw new TrSessionGone();
  let claims: {
    act?: { acc?: { owner?: { default?: { sec?: unknown[] } } } };
    grant?: { acc?: { aas?: { sec?: unknown[] }[] }[] };
  };
  try {
    const value = decodeURIComponent(raw);
    const parts = value.split('.');
    const payload = parts.length === 3 ? (parts[1] as string) : value;
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Trade Republic claims are unreadable');
  }
  const own = claims?.act?.acc?.owner?.default?.sec?.[0];
  const granted = (claims?.grant?.acc ?? []).flatMap((a) => (a.aas ?? []).flatMap((x) => x.sec ?? []))[0];
  const sec = own ?? granted;
  if (sec === undefined || sec === null || sec === '') throw new Error('Trade Republic claims name no securities account');
  return String(sec);
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

type Read = (subs: Record<string, unknown>[]) => Promise<(unknown | null)[]>;

interface RawPosition {
  isin?: string;
  name?: string | null;
  averageBuyIn?: string | number;
  netSize?: string | number;
}

interface RawTimeline {
  items?: {
    id?: string;
    timestamp?: string;
    title?: string;
    subtitle?: string | null;
    amount?: { currency?: string; value?: number } | null;
    status?: string;
    eventType?: string;
  }[];
  cursors?: { after?: string | null };
}

export class TradeRepublic {
  private readonly now: () => number;
  private readonly readTimeoutMs: number;
  private readonly maxTimelinePages: number;
  private version: { value: string; at: number } | null = null;

  constructor(
    private readonly f: typeof fetch,
    private readonly socket: TrSocketFactory,
    opts: TradeRepublicOptions = {},
  ) {
    this.now = opts.now ?? Date.now;
    this.readTimeoutMs = opts.readTimeoutMs ?? READ_TIMEOUT_MS;
    this.maxTimelinePages = opts.maxTimelinePages ?? MAX_TIMELINE_PAGES;
  }

  /** The web app's version, fetched at most once a day; a stale one is used while a new fetch fails. */
  private async appVersion(): Promise<string> {
    const now = this.now();
    if (this.version && now - this.version.at < DAY_MS) return this.version.value;
    try {
      const res = await this.f(VERSION_URL, { headers: { 'User-Agent': USER_AGENT } });
      const value = res.ok ? (await res.text()).trim() : '';
      if (value) {
        this.version = { value, at: now };
        return value;
      }
    } catch {
      // Fall through to the stale version, if any.
    }
    if (this.version) return this.version.value;
    throw new Error('Trade Republic app version unavailable');
  }

  private async headers(jar: TrCookies): Promise<Record<string, string>> {
    // Without the device id Trade Republic answers 400/401, which would read as a lost session.
    const deviceId = jar[DEVICE_ID];
    if (!deviceId) throw new Error('Trade Republic cookies carry no device id');
    const cookie = cookieHeader(jar);
    return {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
      Origin: ORIGIN,
      Referer: `${ORIGIN}/`,
      'accept-language': 'es',
      'x-tr-platform': 'web',
      'x-tr-app-version': await this.appVersion(),
      'x-tr-device-info': deviceInfo(deviceId, this.now()),
      ...(cookie ? { Cookie: cookie } : {}),
    };
  }

  async startLogin(p: { phone: string; pin: string; deviceId: string }): Promise<{ processId: string; cookies: TrCookies }> {
    const res = await this.f(`${API}/api/v2/auth/web/login`, {
      method: 'POST',
      headers: { ...(await this.headers({ [DEVICE_ID]: p.deviceId })), 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: p.phone, pin: p.pin }),
    });
    if (!res.ok) throw new Error(`Trade Republic login failed: ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { processId?: string };
    if (!body.processId) throw new Error('Trade Republic login gave no process');
    return { processId: body.processId, cookies: mergeCookies({ [DEVICE_ID]: p.deviceId }, res.headers.getSetCookie(), this.now()) };
  }

  /** One check of the login: still waiting for the approval, expired (about two minutes), or the session's cookies. */
  async pollLogin(processId: string, cookies: TrCookies): Promise<'waiting' | 'expired' | { cookies: TrCookies }> {
    const res = await this.f(`${API}/api/v2/auth/web/login/processes/${encodeURIComponent(processId)}`, {
      headers: await this.headers(cookies),
    });
    if (res.status === 410) return 'expired';
    if (!res.ok) throw new Error(`Trade Republic login check failed: ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { status?: string };
    if (body.status === 'PENDING') return 'waiting';
    if (body.status !== 'CONFIRMED') return 'expired';
    const set = res.headers.getSetCookie();
    const named = setNames(set, this.now());
    if (!named.has('tr_session') || !named.has('tr_refresh')) throw new Error('Trade Republic login gave no session');
    return { cookies: { ...mergeCookies(cookies, set, this.now()), [SESSION_AT]: String(this.now()) } };
  }

  /** A new `tr_session` from `tr_refresh` (which is kept: it is not rotated). */
  async refresh(cookies: TrCookies): Promise<TrCookies> {
    const res = await this.f(`${API}/api/v1/auth/web/session`, { headers: await this.headers(cookies) });
    if (res.status === 401) throw new TrSessionGone();
    if (!res.ok) throw new Error(`Trade Republic session refresh failed: ${res.status}`);
    const set = res.headers.getSetCookie();
    if (!setNames(set, this.now()).has('tr_session')) throw new Error('Trade Republic refresh gave no session');
    return { ...mergeCookies(cookies, set, this.now()), [SESSION_AT]: String(this.now()) };
  }

  /** `cookies` itself while its session is younger than four minutes; otherwise the refreshed cookies. */
  async fresh(cookies: TrCookies): Promise<TrCookies> {
    const at = num(cookies[SESSION_AT]);
    if (cookies.tr_session && at !== null && this.now() - at < SESSION_FRESH_MS) return cookies;
    return this.refresh(cookies);
  }

  async portfolio(cookies: TrCookies): Promise<TrPosition[]> {
    const sec = secAccNo(cookies);
    return this.withSocket(cookies, async (read) => {
      const [pf] = await read([{ type: 'compactPortfolioByType', secAccNo: sec }]);
      if (!pf) throw new Error('Trade Republic portfolio read failed');
      const categories = (pf as { categories?: { categoryType?: string; positions?: RawPosition[] }[] }).categories ?? [];
      const held = categories.flatMap((c) =>
        (c.positions ?? []).flatMap((p) => {
          // A missing field means the answer's shape changed: fail rather than show a made-up number.
          const shares = num(p.netSize);
          if (!p.isin) throw new Error('Trade Republic position without isin');
          if (shares === null) throw new Error('Trade Republic position without netSize');
          if (shares === 0) return [];
          const averagePrice = num(p.averageBuyIn);
          if (averagePrice === null) throw new Error('Trade Republic position without averageBuyIn');
          const kind: TrPosition['kind'] = c.categoryType === 'cryptos' ? 'crypto' : 'stock';
          return [{ isin: p.isin, name: p.name || p.isin, kind, shares, averagePrice }];
        }),
      );
      const ids = [...new Set(held.map((p) => `${p.isin}.${p.kind === 'crypto' ? 'BHS' : 'LSX'}`))];
      const tickers = await read(ids.map((id) => ({ type: 'ticker', id })));
      const prices = new Map(ids.map((id, i) => [id, num((tickers[i] as { last?: { price?: unknown } } | null)?.last?.price)]));
      return held.map((p) => {
        const price = prices.get(`${p.isin}.${p.kind === 'crypto' ? 'BHS' : 'LSX'}`) ?? null;
        return { ...p, price, value: price === null ? null : Math.round(p.shares * price * 100) / 100, currency: 'EUR' as const };
      });
    });
  }

  async cash(cookies: TrCookies): Promise<{ amount: number; currency: string }[]> {
    return this.withSocket(cookies, async (read) => {
      const [cash] = await read([{ type: 'cash' }]);
      if (!Array.isArray(cash)) throw new Error('Trade Republic cash read failed');
      return (cash as { amount?: unknown; currencyId?: string }[]).map((c) => {
        const amount = num(c.amount);
        if (amount === null) throw new Error('Trade Republic cash without amount');
        return { amount, currency: c.currencyId ?? '' };
      });
    });
  }

  /** Money movements on or after `since` (YYYY-MM-DD), newest first. Items without an amount (documents) are left out. */
  async transactions(cookies: TrCookies, since: string): Promise<TrTransaction[]> {
    return this.withSocket(cookies, async (read) => {
      const out: TrTransaction[] = [];
      let after: string | null = null;
      for (let page = 0; ; page++) {
        if (page === this.maxTimelinePages) throw new Error(`Trade Republic transactions go past ${this.maxTimelinePages} pages`);
        const [raw] = await read([after === null ? { type: 'timelineTransactions' } : { type: 'timelineTransactions', after }]);
        if (!raw) throw new Error('Trade Republic transactions read failed');
        const tl = raw as RawTimeline;
        let older = false;
        for (const it of tl.items ?? []) {
          const at = it.timestamp ? Date.parse(it.timestamp) : NaN;
          if (Number.isNaN(at)) continue;
          const date = madridDate.format(at);
          if (date < since) {
            older = true;
            continue;
          }
          const amount = num(it.amount?.value);
          if (!it.id || amount === null) continue;
          out.push({
            id: it.id,
            date,
            title: it.title ?? '',
            subtitle: it.subtitle ?? null,
            amount,
            currency: it.amount?.currency ?? '',
            status: it.status ?? '',
            eventType: it.eventType ?? '',
          });
        }
        after = tl.cursors?.after ?? null;
        if (older || !after) break;
      }
      return out;
    });
  }

  /**
   * Opens the socket with the cookies, says `connect`, hands `fn` a `read` that
   * subscribes, keeps each sub's first full answer (`A`, then `unsub`) or null
   * (`E`, timeout, socket closed), and closes the socket when `fn` is done.
   */
  private async withSocket<T>(cookies: TrCookies, fn: (read: Read) => Promise<T>): Promise<T> {
    const version = await this.appVersion();
    const ws = this.socket(WS_URL, { Cookie: cookieHeader(cookies), Origin: ORIGIN, 'User-Agent': USER_AGENT });
    const pending = new Map<number, (v: unknown | null) => void>();
    let next = 1;
    let closed = false;
    let connected = false;
    let onConnected!: () => void;
    let onFailed!: (e: Error) => void;
    const ready = new Promise<void>((resolve, reject) => {
      onConnected = resolve;
      onFailed = reject;
    });
    const connectTimer = setTimeout(() => onFailed(new Error('Trade Republic socket timed out')), this.readTimeoutMs);

    ws.onopen = () => {
      ws.send(
        `connect 31 ${JSON.stringify({
          locale: 'es',
          platformId: 'webtrading',
          platformVersion: 'firefox - 138.0',
          clientId: 'app.traderepublic.com',
          clientVersion: version,
        })}`,
      );
    };
    ws.onmessage = (ev) => {
      const msg = String(ev.data);
      if (msg === 'connected') {
        connected = true;
        clearTimeout(connectTimer);
        onConnected();
        return;
      }
      const m = /^(\d+) ([ADCE])(?: ([\s\S]*))?$/.exec(msg);
      if (!m) return;
      const id = Number(m[1]);
      const settle = pending.get(id);
      if (!settle) return;
      if (m[2] === 'A') {
        let body: unknown = null;
        try {
          body = JSON.parse(m[3] ?? '');
        } catch {
          body = null;
        }
        settle(body);
        if (!closed) ws.send(`unsub ${id}`);
      } else if (m[2] === 'E') {
        settle(null);
      }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      closed = true;
      clearTimeout(connectTimer);
      if (!connected) onFailed(new Error('Trade Republic socket closed'));
      for (const settle of [...pending.values()]) settle(null);
    };

    const read: Read = (subs) =>
      Promise.all(
        subs.map(
          (sub) =>
            new Promise<unknown | null>((resolve) => {
              if (closed) return resolve(null);
              const id = next++;
              const timer = setTimeout(() => {
                settle(null);
                if (!closed) ws.send(`unsub ${id}`);
              }, this.readTimeoutMs);
              const settle = (v: unknown | null) => {
                clearTimeout(timer);
                pending.delete(id);
                resolve(v);
              };
              pending.set(id, settle);
              ws.send(`sub ${id} ${JSON.stringify(sub)}`);
            }),
        ),
      );

    try {
      await ready;
      return await fn(read);
    } finally {
      clearTimeout(connectTimer);
      if (!closed) {
        closed = true;
        ws.close();
      }
    }
  }
}
