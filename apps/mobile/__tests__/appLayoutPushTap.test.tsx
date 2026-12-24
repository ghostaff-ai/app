// A tapped push opens from the (app) layout only once the person is past every
// step of the way in (profile, organisation, an AI account for an owner) and its
// Stack is on screen: any earlier, a guard would redirect the route away.
import { act, render } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import AppLayout, { ErrorBoundary, unstable_settings } from '@/app/(app)/_layout';

const mockOpenPushTap = jest.fn();
jest.mock('@/lib/push/PushProvider', () => ({ useOpenPushTap: (ready: boolean) => mockOpenPushTap(ready) }));
const mockOpenShare = jest.fn();
jest.mock('@/lib/share/incoming', () => ({ useOpenShare: (ready: boolean) => mockOpenShare(ready) }));

const mockHeldLink = jest.fn();
jest.mock('@/lib/hooks/useOpenedLink', () => ({ useHeldLink: (...a: unknown[]) => mockHeldLink(...a) }));

const mockState = {
  org: { loading: false, error: null as string | null, active: { id: 'org-1', name: 'Órdago', role: 'owner' } as object | null, organizations: [{}] },
  me: { loading: false, error: null as string | null, profile: { fullName: 'Jaime' } as object | null },
  connections: { loaded: true, error: null as string | null, items: [{ kind: 'ai' }] },
  hasAiAccount: true,
};
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ ...mockState.org, reload: () => {} }) }));
jest.mock('@/lib/profile/ProfileContext', () => ({ useProfile: () => ({ ...mockState.me, reload: () => {} }) }));
const mockQueueStopped = jest.fn();
const mockStartSendQueue = jest.fn((..._: unknown[]) => mockQueueStopped);
jest.mock('@/lib/sendQueue', () => ({ startSendQueue: (...a: unknown[]) => mockStartSendQueue(...a) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } } }) }));
const mockEngine = { url: 'https://engine' };
jest.mock('@/lib/hooks/useCountScreens', () => ({ useCountScreens: () => {} }));
jest.mock('@/lib/hooks/useConnections', () => ({ useConnections: () => mockState.connections, useEngine: () => mockEngine }));
jest.mock('@/lib/connections', () => ({ hasAiAccount: () => mockState.hasAiAccount }));
jest.mock('@/lib/layout', () => ({ useIsDesktop: () => false }));
jest.mock('@/lib/header', () => ({ headerFor: () => ({}) }));
jest.mock('@/lib/theme', () => ({ usePalette: () => ({}) }));
jest.mock('@/components/Sidebar', () => ({ Sidebar: () => null }));
jest.mock('@/components/DesktopListColumn', () => ({ DesktopListColumn: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/components/CloseButton', () => ({ CloseButton: () => null }));
jest.mock('@/components/ui', () => ({ Loading: () => null, Notice: () => null, Button: () => null }));
jest.mock('@/components/player/NowPlaying', () => ({ NowPlayingTop: ({ children }: { children: ReactNode }) => children, NowPlayingBand: () => null }));
jest.mock('expo-router', () => {
  const Stack = ({ children }: { children: ReactNode }) => children;
  Stack.Protected = ({ guard, redirectTo, children }: { guard: boolean; redirectTo: string; children: ReactNode }) => {
    mockStep = redirectTo;
    return guard ? children : null;
  };
  Stack.Screen = ({ name, options }: { name: string; options: object }) => { mockScreens.push(name); mockOptions[name] = options; return null; };
  return { Stack, usePathname: () => mockPath };
});

const mockScreens: string[] = [];
const mockOptions: Record<string, object> = {};
/** Where someone who isn't past the way in is sent. */
let mockStep: string;
let mockPath = '/';
let mockClosing = { day: null as string | null, known: true, error: null as string | null };
jest.mock('@/lib/accountClosing', () => ({ useAccountClosing: () => ({ ...mockClosing, reload: () => {} }) }));
let mockConsent = { agreed: true, known: true, error: null as string | null };
jest.mock('@/lib/aiConsent', () => ({ useAiConsent: () => ({ ...mockConsent, reload: () => {} }) }));
const mockClosingSpaces = { mine: [] as object[], known: true, error: null as string | null };
jest.mock('@/lib/closingSpaces', () => ({ useClosingSpaces: () => ({ ...mockClosingSpaces, reload: () => {} }) }));

const mockBringAhead = jest.fn((): Promise<unknown>[] => []);
jest.mock('@/components/screensAhead', () => ({ bringScreensAhead: () => mockBringAhead() }));

const lastReady = () => mockOpenPushTap.mock.calls.at(-1)?.[0];

beforeEach(() => {
  mockOpenPushTap.mockClear();
  mockScreens.length = 0;
  mockPath = '/';
  mockClosing = { day: null, known: true, error: null };
  mockConsent = { agreed: true, known: true, error: null };
  mockClosingSpaces.mine = [];
  mockClosingSpaces.known = true;
  mockState.org = { loading: false, error: null, active: { id: 'org-1', name: 'Órdago', role: 'owner' }, organizations: [{}] };
  mockState.me = { loading: false, error: null, profile: { fullName: 'Jaime' } };
  mockState.connections = { loaded: true, error: null, items: [{ kind: 'ai' }] };
  mockState.hasAiAccount = true;
});

describe('the (app) layout releasing a tapped push', () => {
  it('releases it once every step has passed', async () => {
    await render(<AppLayout />);
    expect(lastReady()).toBe(true);
  });

  it('holds it while the organisation, the profile or the connections are loading', async () => {
    mockState.org.loading = true;
    await render(<AppLayout />);
    expect(lastReady()).toBe(false);

    mockState.org.loading = false;
    mockState.me.loading = true;
    await render(<AppLayout />);
    expect(lastReady()).toBe(false);

    mockState.me.loading = false;
    mockState.connections = { loaded: false, error: null, items: [] };
    await render(<AppLayout />);
    expect(lastReady()).toBe(false);
  });

  it('doesn’t wait for the connections of someone who isn’t an owner: the AI account isn’t theirs to connect', async () => {
    mockState.org.active = { id: 'org-1', name: 'Órdago', role: 'member' };
    mockState.connections = { loaded: false, error: null, items: [] };
    const { rerender } = await render(<AppLayout />);
    expect(lastReady()).toBe(true);
    // Switching to a space they own keeps the screens mounted while its connections are read.
    mockScreens.length = 0;
    mockState.org.active = { id: 'org-2', name: 'Ventas', role: 'owner' };
    await rerender(<AppLayout />);
    expect(mockScreens).toContain('(tabs)');
  });

  it('holds it while a step of the way in is still to do', async () => {
    mockState.me.profile = null;
    await render(<AppLayout />);
    expect(lastReady()).toBe(false);

    mockState.me.profile = { fullName: 'Jaime' };
    mockState.org.active = null;
    await render(<AppLayout />);
    expect(lastReady()).toBe(false);

    mockState.org.active = { id: 'org-1', name: 'Órdago', role: 'owner' };
    mockState.hasAiAccount = false;
    await render(<AppLayout />);
    expect(lastReady()).toBe(false);
  });

  it('holds it while the account could not be loaded', async () => {
    mockState.org.error = 'sin red';
    await render(<AppLayout />);
    expect(lastReady()).toBe(false);
  });
});

describe('the yes to the AI getting their data', () => {
  it('is asked of anyone in a space, owner or not, before the tabs, a push, a link or what was shared', async () => {
    mockConsent.agreed = false;
    for (const role of ['owner', 'member']) {
      mockScreens.length = 0;
      mockState.org.active = { id: 'org-1', name: 'Órdago', role };
      await render(<AppLayout />);
      expect(mockScreens).toContain('datos-ia');
      expect(mockScreens).not.toContain('(tabs)');
      expect(mockScreens).toContain('borrar-cuenta');
      expect(mockStep).toBe('/datos-ia');
      expect(lastReady()).toBe(false);
      expect(mockOpenShare.mock.calls.at(-1)?.[0]).toBe(false);
      expect(mockHeldLink.mock.calls.at(-1)?.[0]).toBe('named');
    }
  });

  it('comes after an owner connects the AI, which it names', async () => {
    mockConsent.agreed = false;
    mockState.hasAiAccount = false;
    await render(<AppLayout />);
    expect(mockScreens).toContain('conectar-ia');
    expect(mockScreens).not.toContain('datos-ia');
  });

  it('is never asked again of who said it', async () => {
    await render(<AppLayout />);
    expect(mockScreens).toContain('(tabs)');
    expect(mockScreens).not.toContain('datos-ia');
  });

  it('waits to know, and when it can’t be read lets them in to what they have and sends nothing', async () => {
    mockStartSendQueue.mockClear();
    mockConsent = { agreed: false, known: false, error: null };
    await render(<AppLayout />);
    expect(mockScreens).toEqual([]);
    mockConsent.error = 'sin red';
    await render(<AppLayout />);
    expect(mockScreens).toContain('(tabs)');
    expect(mockStartSendQueue).not.toHaveBeenCalled();
  });

  it('keeps what waits to be sent until then', async () => {
    mockStartSendQueue.mockClear();
    mockConsent.agreed = false;
    await render(<AppLayout />);
    expect(mockStartSendQueue).not.toHaveBeenCalled();
  });
});

it('sends the voice notes the person has waiting, from any screen, until they leave', async () => {
  const { unmount } = await render(<AppLayout />);
  expect(mockStartSendQueue).toHaveBeenCalledWith('ana', mockEngine);
  await unmount();
  expect(mockQueueStopped).toHaveBeenCalled();
});

it('opens what another app shared at the same point as a tapped push', async () => {
  mockState.me.profile = null;
  await render(<AppLayout />);
  expect(mockOpenShare.mock.calls.at(-1)?.[0]).toBe(false);
  mockState.me.profile = { fullName: 'Jaime' };
  await render(<AppLayout />);
  expect(mockOpenShare.mock.calls.at(-1)?.[0]).toBe(true);
});

it('holds a push and what was shared until the last step has left the screen, or it would replace them', async () => {
  const both = () => [lastReady(), mockOpenShare.mock.calls.at(-1)?.[0]];
  for (const done of ['/datos-ia', '/conectar-ia/anthropic']) {
    mockPath = done;
    await render(<AppLayout />);
    expect(both()).toEqual([false, false]);
  }
  // Open from inside too, where nothing takes the person off them.
  for (const open of ['/', '/crear-empresa', '/unirme', '/espacio-cerrado']) {
    mockPath = open;
    await render(<AppLayout />);
    expect(both()).toEqual([true, true]);
  }
});

describe('a link opened before being let in', () => {
  const stage = async () => {
    await render(<AppLayout />);
    return mockHeldLink.mock.calls.at(-1);
  };

  it('is told how far in the person is, and who they are', async () => {
    expect(await stage()).toEqual(['in', 'ana']);
    mockState.hasAiAccount = false;
    expect(await stage()).toEqual(['named', 'ana']);
    mockState.org.active = null;
    expect(await stage()).toEqual(['named', 'ana']);
    mockState.me.profile = null;
    expect(await stage()).toEqual(['unnamed', 'ana']);
    mockClosing.day = '2027-01-22T10:00:00Z';
    expect(await stage()).toEqual(['closing', 'ana']);
  });

  it('opens nothing while the account loads or could not be loaded', async () => {
    mockState.me.loading = true;
    expect(await stage()).toEqual(['loading', 'ana']);
    mockState.me.loading = false;
    mockState.org.error = 'sin red';
    expect(await stage()).toEqual(['loading', 'ana']);
  });

  it('waits for a finished step to leave, or the step would replace it', async () => {
    for (const done of ['/entrar', '/bienvenida', '/empezar', '/crear-empresa', '/unirme', '/conectar-ia/anthropic', '/datos-ia']) {
      mockPath = done;
      expect(await stage()).toEqual(['loading', 'ana']);
    }
    // The step they are on is where they are.
    mockState.org.active = null;
    mockPath = '/empezar';
    expect(await stage()).toEqual(['named', 'ana']);
  });

  it('comes after a tapped push, which forgets it, and before what was shared, which opens over it', async () => {
    mockOpenShare.mockClear();
    mockHeldLink.mockClear();
    await stage();
    const at = (m: jest.Mock) => m.mock.invocationCallOrder[0]!;
    expect(at(mockOpenPushTap)).toBeLessThan(at(mockHeldLink));
    expect(at(mockHeldLink)).toBeLessThan(at(mockOpenShare));
  });
});

describe('an account being deleted', () => {
  it('sees its day and the way back, and no step of the way in', async () => {
    mockState.org.active = null;
    mockClosing.day = '2027-01-22T10:00:00Z';
    await render(<AppLayout />);
    expect(mockScreens).toEqual(['cuenta-cerrada']);
  });

  it('waits to know before asking someone with no space what Ghostaff is for', async () => {
    mockState.org.active = null;
    mockClosing.known = false;
    await render(<AppLayout />);
    expect(mockScreens).toEqual([]);
  });

  it.each(['no name yet', 'no space', 'no AI account'])('can be asked for from the step before the tabs: %s', async (held) => {
    if (held === 'no name yet') mockState.me.profile = null;
    if (held !== 'no AI account') mockState.org.active = null;
    mockState.hasAiAccount = false;
    await render(<AppLayout />);
    expect(mockScreens).not.toContain('(tabs)');
    expect(mockScreens).toContain('borrar-cuenta');
    // The only owner of a company with others names another there, though its tabs are closed to them.
    expect(mockScreens.includes('persona/[id]')).toBe(held === 'no AI account');
    // Each with its own way out: on an iPhone a page over a modal has no back arrow.
    for (const name of ['borrar-cuenta', 'personas', 'persona/[id]'].filter((n) => mockScreens.includes(n)))
      expect(mockOptions[name]).toMatchObject({ presentation: 'modal', headerRight: expect.any(Function) });
  });

  it('never keeps out someone who is in a space', async () => {
    mockClosing = { day: null, known: false, error: 'sin red' };
    await render(<AppLayout />);
    expect(mockScreens).toContain('(tabs)');
    expect(lastReady()).toBe(true);
  });
});

it('sends whoever closed their only space to it, and waits to know before sending anyone to start', async () => {
  mockState.org.active = null;
  mockClosingSpaces.mine = [{ id: 'o1' }];
  await render(<AppLayout />);
  expect(mockStep).toBe('/espacio-cerrado');
  expect(mockScreens).toContain('espacio-cerrado');
  mockScreens.length = 0;
  mockClosingSpaces.mine = [];
  mockClosingSpaces.known = false;
  await render(<AppLayout />);
  expect(mockScreens).toEqual([]);
  mockClosingSpaces.known = true;
  await render(<AppLayout />);
  expect(mockStep).toBe('/empezar');
});

// Without it one screen's crash takes the whole navigator down: the sidebar, and where the person was going.
it('keeps a screen that fails to draw in its own place', () => {
  expect(unstable_settings.screenErrorBoundary).toBe(ErrorBoundary);
});

describe('the files of the screens people visit next, on the web', () => {
  const os = Platform.OS;
  const connection = Object.getOwnPropertyDescriptor(navigator, 'connection');
  const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

  beforeEach(() => {
    jest.useFakeTimers();
    mockBringAhead.mockClear();
    Platform.OS = 'web';
  });
  afterEach(() => {
    jest.useRealTimers();
    Platform.OS = os;
    if (connection) Object.defineProperty(navigator, 'connection', connection);
    else delete (navigator as { connection?: object }).connection;
  });

  it('come once, when the app has been open a moment', async () => {
    mockState.org.loading = true;
    const { rerender } = await render(<AppLayout />);
    await pass(10_000);
    expect(mockBringAhead).not.toHaveBeenCalled();
    mockState.org.loading = false;
    await rerender(<AppLayout />);
    await pass(1_400);
    expect(mockBringAhead).not.toHaveBeenCalled();
    await pass(200);
    await rerender(<AppLayout />);
    await pass(10_000);
    expect(mockBringAhead).toHaveBeenCalledTimes(1);
  });

  it('may fail without a word: the visit asks for them again', async () => {
    const lost = Promise.reject(new Error('sin red'));
    const handled = jest.spyOn(lost, 'catch');
    mockBringAhead.mockReturnValueOnce([lost]);
    await render(<AppLayout />);
    await pass(2_000);
    expect(handled).toHaveBeenCalledTimes(1);
    await expect(handled.mock.results[0]!.value).resolves.toBeUndefined();
  });

  it('never come on a phone, whose app has them all', async () => {
    Platform.OS = 'android';
    await render(<AppLayout />);
    await pass(10_000);
    expect(mockBringAhead).not.toHaveBeenCalled();
  });

  it('don’t come for someone saving data', async () => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } });
    await render(<AppLayout />);
    await pass(10_000);
    expect(mockBringAhead).not.toHaveBeenCalled();
  });

  it('don’t come after leaving', async () => {
    const { unmount } = await render(<AppLayout />);
    await unmount();
    await pass(10_000);
    expect(mockBringAhead).not.toHaveBeenCalled();
  });
});
