// Where someone was going when a step of the way in stopped them (lib/openedLink.ts): which addresses are followed, for
// whom, and for how long.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Platform } from 'react-native';
import { addressOf, forgetLink, LINK_LIVES_MS, linkOpened, linkPath, nextLink, restoreLink } from '@/lib/openedLink';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
});
const os = Platform.OS;
const onWeb = () => Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });

beforeEach(() => {
  store.clear();
  forgetLink();
});
afterEach(() => Object.defineProperty(Platform, 'OS', { configurable: true, value: os }));

describe('an address', () => {
  it.each([
    ['/decision/d1', '/decision/d1'],
    ['/unirme', '/unirme'],
    ['/empresa/conexiones/', '/empresa/conexiones'],
    ['/decision//d1', '/decision/d1'],
    ['/empresa?seccion=ia#x', '/empresa?seccion=ia'],
    ['/empresa/conexiones/clave?name=a%26b%20c', '/empresa/conexiones/clave?name=a%26b%20c'],
    ['/memoria/notas%20de%20hoy.md', '/memoria/notas%20de%20hoy.md'],
  ])('%s is a screen of ours', (given, kept) => expect(linkPath(given)).toBe(kept));

  it.each([
    '', '/', '//evil.com/decision/d1', '/\\evil.com', 'https://evil.com/decision/d1', 'javascript:alert(1)', 'decision/d1',
    '/https://evil.com', '/decision/../../x', '/decision/%2e%2e/x', '/decision/%2f%2fevil.com', '/decision/%5cevil.com', '/decision/%0ax',
    '/decision/%', '/decision/a b', '/(app)/decision/d1', '/entrar', '/bienvenida', '/empezar', '/conectar-ia', '/autorizar?authorization_id=a',
    '/no-es-nuestra', `/decision/${'x'.repeat(1000)}`,
  ])('%s is not followed', (given) => expect(linkPath(given)).toBeNull());

  it('keeps no code nor token', () => {
    expect(linkPath('/empresa/conexiones/google?code=c&state=s&access_token=t&id=c1#access_token=t')).toBe('/empresa/conexiones/google?id=c1');
  });

  it('comes out of our scheme on a phone, and of our origin and folder on the web', () => {
    expect(addressOf('ghostaff://decision/d1?m=1', null)).toBe('/decision/d1?m=1');
    expect(addressOf('ghostaff:///decision/d1', null)).toBe('/decision/d1');
    expect(addressOf('com.googleusercontent.apps.1:/oauth2redirect?code=c', null)).toBeNull();
    expect(addressOf('https://evil.com/decision/d1', null)).toBeNull();
    const web = { origin: 'https://ghostaff.ai', base: '/app' };
    expect(addressOf('https://ghostaff.ai/app/decision/d1', web)).toBe('/decision/d1');
    expect(addressOf('https://ghostaff.ai/app', web)).toBe('/');
    expect(addressOf('https://ghostaff.ai/apple/decision/d1', web)).toBeNull();
    expect(addressOf('https://ghostaff.ai.evil.com/app/decision/d1', web)).toBeNull();
    expect(addressOf('http://localhost:8083/decision/d1', { origin: 'http://localhost:8083', base: '' })).toBe('/decision/d1');
  });
});

describe('a link opened while signed out', () => {
  it('opens once, when the person is past every step', () => {
    linkOpened('/decision/d1');
    expect(nextLink('out', null)).toBeNull();
    for (const stage of ['loading', 'unnamed', 'named'] as const) expect(nextLink(stage, 'ana')).toBeNull();
    expect(nextLink('in', 'ana')).toBe('/decision/d1');
    expect(nextLink('in', 'ana')).toBeNull();
  });

  it('shows an invitation as soon as they have a name', () => {
    linkOpened('/unirme');
    nextLink('out', null);
    expect(nextLink('unnamed', 'ana')).toBeNull();
    expect(nextLink('named', 'ana')).toBe('/unirme');
  });

  it('waits while the account is being deleted', () => {
    linkOpened('/unirme');
    nextLink('out', null);
    expect(nextLink('closing', 'ana')).toBeNull();
    expect(nextLink('named', 'ana')).toBe('/unirme');
  });

  it('is not followed by someone else, nor after signing out', () => {
    linkOpened('/decision/d1');
    nextLink('out', null);
    nextLink('loading', 'ana');
    expect(nextLink('out', null)).toBeNull();
    expect(nextLink('in', 'bea')).toBeNull();

    linkOpened('/decision/d1');
    nextLink('out', null);
    nextLink('unnamed', 'ana');
    expect(nextLink('in', 'bea')).toBeNull();
    expect(nextLink('in', 'ana')).toBeNull();
  });

  it('is forgotten after a while', () => {
    linkOpened('/decision/d1', 0);
    nextLink('out', null, 0);
    expect(nextLink('in', 'ana', LINK_LIVES_MS + 1)).toBeNull();
    expect(nextLink('in', 'ana', 1)).toBeNull();
  });

  it('gives way to a newer one, and to a tool that asks to sign in', () => {
    linkOpened('/decision/d1');
    linkOpened('/decision/d2');
    nextLink('out', null);
    expect(nextLink('in', 'ana')).toBe('/decision/d2');

    linkOpened('/decision/d1');
    nextLink('out', null);
    linkOpened('/autorizar?authorization_id=a');
    expect(nextLink('in', 'ana')).toBeNull();
  });

  it('is kept through the sign-in page', () => {
    linkOpened('/decision/d1');
    nextLink('out', null);
    linkOpened('/entrar?code=c');
    expect(nextLink('in', 'ana')).toBe('/decision/d1');
  });
});

it('leaves alone a link no step stopped: the router opened it', () => {
  linkOpened('/decision/d1');
  nextLink('loading', 'ana');
  expect(nextLink('in', 'ana')).toBeNull();
});

describe('on the web, when the page leaves for a sign-in', () => {
  /** The page comes back: memory is new, the tab's storage is not. */
  const comeBack = () => {
    const kept = new Map(store);
    forgetLink();
    kept.forEach((v, k) => store.set(k, v));
    restoreLink();
    linkOpened('/entrar');
  };

  it('is still there, and gone once opened', () => {
    onWeb();
    linkOpened('/decision/d1?code=secreto');
    expect(store.size).toBe(0);
    nextLink('out', null);
    expect([...store.values()].join()).not.toContain('secreto');
    comeBack();
    expect(nextLink('in', 'ana')).toBe('/decision/d1');
    expect(store.size).toBe(0);
  });

  it('is still only theirs', () => {
    onWeb();
    linkOpened('/decision/d1');
    nextLink('out', null);
    nextLink('unnamed', 'ana');
    comeBack();
    expect(nextLink('in', 'bea')).toBeNull();
  });

  it.each(['{"path":"//evil.com","at":1}', '{"path":"https://evil.com","at":1}', '{"path":7}', 'no', '[]'])('ignores what it did not write: %s', (raw) => {
    onWeb();
    store.set('ghostaff.openedLink', raw);
    restoreLink();
    expect(nextLink('in', 'ana', 1)).toBeNull();
  });
});

describe('the screens it knows', () => {
  const app = join(__dirname, '../app/(app)');
  // Steps of the way in, and the sheet for what another app shared: nobody is sent to one by a link.
  const NOT_FOLLOWED = ['bienvenida', 'compartir', 'conectar-ia', 'crear-empresa', 'cuenta-cerrada', 'datos-ia', 'empezar', 'espacio-cerrado'];
  const names = (dir: string) => readdirSync(dir).filter((n) => !/^[_(]|^index\./.test(n)).map((n) => n.replace(/\.tsx$/, ''));

  it('are every screen of the app, or named here as not followed', () => {
    const all = [...names(app), ...names(join(app, '(tabs)'))];
    expect(all.length).toBeGreaterThan(30);
    expect(all.filter((n) => !linkPath(`/${n}/x`)).sort()).toEqual(NOT_FOLLOWED);
    for (const n of NOT_FOLLOWED) expect(all).toContain(n);
  });

  it('get every parameter they may read', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
    const read = [...files(app), ...files(join(__dirname, '../components'))]
      .flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/use(?:Local|Global)SearchParams<\{([^}]*)\}/g)])
      .flatMap((m) => [...m[1]!.matchAll(/(\w+)\?:/g)].map((p) => p[1]!));
    expect(read.length).toBeGreaterThan(10);
    // `zoom` grows a decision out of its card in a chat: opened from a link there is none.
    expect([...new Set(read)].filter((p) => !linkPath(`/info?${p}=1`)!.includes(p))).toEqual(['zoom']);
  });
});
