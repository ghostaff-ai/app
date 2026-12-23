// When the app says it can't reach the service (lib/connection.ts), and when it keeps quiet.
import { Platform } from 'react-native';
import { followConnection, lookAtService, LOOKS, SLOW_MS, type Trouble, watchedFetch } from '@/lib/connection';

jest.mock('@/lib/env', () => ({ supabaseUrl: 'https://db', supabaseAnonKey: 'anon', engineUrl: 'https://engine/' }));

let found: Trouble | null;
const look = jest.fn(async () => found);
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  jest.useFakeTimers();
  look.mockClear();
  found = 'offline';
});
afterEach(() => jest.useRealTimers());

describe('the notice', () => {
  it('comes after several failed looks in a row, not with the first failure', async () => {
    const c = followConnection(look);
    c.doubt();
    await pass(0);
    expect(look).toHaveBeenCalledTimes(1);
    expect(c.trouble()).toBeNull();
    await pass(2_500);
    expect(c.trouble()).toBeNull();
    await pass(2_500);
    expect(look).toHaveBeenCalledTimes(LOOKS);
    expect(c.trouble()).toBe('offline');
  });

  it('never comes for a blip, and the next one starts counting again', async () => {
    const c = followConnection(look);
    for (let i = 0; i < 4; i++) {
      found = 'offline';
      c.doubt();
      await pass(2_500);
      found = null;
      await pass(2_500);
    }
    expect(c.trouble()).toBeNull();
    const looks = look.mock.calls.length;
    await pass(60_000);
    expect(look).toHaveBeenCalledTimes(looks);
  });

  it('goes by itself when the service answers a look, and the screens read again once', async () => {
    const c = followConnection(look);
    const back = jest.fn();
    c.onBack(back);
    c.doubt();
    await pass(5_000);
    found = null;
    await pass(5_000);
    expect(c.trouble()).toBeNull();
    c.reached();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('goes at once when a request gets its answer, whatever a look in progress says later', async () => {
    const c = followConnection(look);
    c.doubt();
    await pass(5_000);
    let end!: (t: Trouble) => void;
    look.mockImplementationOnce(() => new Promise((r) => (end = r)));
    await pass(5_000);
    c.reached();
    expect(c.trouble()).toBeNull();
    end('offline');
    await pass(60_000);
    expect(c.trouble()).toBeNull();
  });

  it('says it is the service when it is, and changes if it turns out to be the network', async () => {
    found = 'down';
    const c = followConnection(look);
    c.doubt();
    await pass(5_000);
    expect(c.trouble()).toBe('down');
    found = 'offline';
    await pass(5_000);
    expect(c.trouble()).toBe('offline');
  });

  it('looks at once when the browser has a network again', async () => {
    const c = followConnection(look);
    c.lookNow();
    expect(look).not.toHaveBeenCalled();
    c.doubt();
    await pass(5_000);
    found = null;
    c.lookNow();
    await pass(0);
    expect(c.trouble()).toBeNull();
  });
});

describe('in the background', () => {
  it('nothing counts, and nothing is said on returning when all is well', async () => {
    const c = followConnection(look);
    c.leave();
    c.doubt();
    await pass(60_000);
    expect(look).not.toHaveBeenCalled();
    c.comeBack();
    await pass(60_000);
    expect(look).not.toHaveBeenCalled();
    expect(c.trouble()).toBeNull();
  });

  it('what was said is taken back and has to be found out again; the screens are still owed a read', async () => {
    const c = followConnection(look);
    const back = jest.fn();
    c.onBack(back);
    c.doubt();
    await pass(5_000);
    c.leave();
    expect(c.trouble()).toBeNull();
    c.comeBack();
    await pass(0);
    expect(c.trouble()).toBeNull();
    found = null;
    await pass(2_500);
    expect(c.trouble()).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);
  });
});

describe('a request', () => {
  const c = { doubt: jest.fn(), reached: jest.fn() };
  const real = globalThis.fetch;
  const answers = (f: () => Promise<Partial<Response>>) => (globalThis.fetch = f as unknown as typeof fetch);
  beforeEach(() => {
    c.doubt.mockClear();
    c.reached.mockClear();
  });
  afterEach(() => (globalThis.fetch = real));

  it('answered, even with a refusal, reaches the service; the engine answering proves nothing about the database', async () => {
    answers(async () => ({ status: 403 }));
    await watchedFetch(c, true)('x');
    expect(c.reached).toHaveBeenCalledTimes(1);
    await watchedFetch(c, false)('x');
    expect(c.reached).toHaveBeenCalledTimes(1);
    await pass(SLOW_MS);
    expect(c.doubt).not.toHaveBeenCalled();
  });

  it('that fails, that the service breaks on, or that takes long raises a doubt, and fails as it did', async () => {
    const error = new TypeError('Failed to fetch');
    answers(async () => {
      throw error;
    });
    await expect(watchedFetch(c, true)('x')).rejects.toBe(error);
    expect(c.doubt).toHaveBeenCalledTimes(1);
    answers(async () => ({ status: 503 }));
    await watchedFetch(c, true)('x');
    expect(c.doubt).toHaveBeenCalledTimes(2);
    answers(() => new Promise(() => {}));
    void watchedFetch(c, true)('x');
    await pass(SLOW_MS);
    expect(c.doubt).toHaveBeenCalledTimes(3);
    expect(c.reached).not.toHaveBeenCalled();
  });
});

describe('a look', () => {
  const real = globalThis.fetch;
  const os = Platform.OS;
  afterEach(() => {
    globalThis.fetch = real;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
  });
  /** What each host answers: a status, or nothing. */
  const hosts = (db: number | null, engine: number | null) => {
    globalThis.fetch = (async (url: string) => {
      const status = url.startsWith('https://db/') ? db : engine;
      if (status === null) throw new TypeError('Network request failed');
      return { status };
    }) as unknown as typeof fetch;
  };

  it.each([
    [200, null, null],
    [401, 200, null],
    [503, null, 'down'],
    [null, 200, 'down'],
    [null, 503, 'down'],
    [null, null, 'offline'],
  ] as const)('database %s, engine %s: %s', async (db, engine, result) => {
    hosts(db, engine);
    await expect(lookAtService()).resolves.toBe(result);
  });

  it('gives up on an answer that never comes', async () => {
    globalThis.fetch = ((_: string, init: RequestInit) =>
      new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(new Error('Aborted'))))) as unknown as typeof fetch;
    const result = lookAtService();
    await pass(4_000);
    await expect(result).resolves.toBe('offline');
  });
});
