// Receiving pushes: the device is registered once the person is signed in and
// has allowed notifications; a tap opens what the push points at, in its
// organisation, once the (app) layout says it can (useOpenPushTap); a reply for
// the chat on screen is not shown; signing out forgets the phone. `pushClient` (the only file that talks to
// expo-notifications) is mocked, except in the last block, which checks how it
// reads a push's data on each platform.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, waitFor } from '@testing-library/react-native';
import { type PushData, pushTag } from '@ghostaff/shared';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { linkOpened, nextLink } from '@/lib/openedLink';
import { FALLBACK_TIME_ZONE, PushProvider, useOpenPushTap, usePush } from '@/lib/push/PushProvider';

type Device = { token: string; platform: 'ios' | 'android'; apnsEnvironment: 'production' | 'sandbox' | null; bundleId: string; clears: boolean };

const mockClient = {
  permission: jest.fn(async () => 'granted'),
  requestPermission: jest.fn(async () => 'granted'),
  deviceToken: jest.fn(async (): Promise<Device | null> => ({ token: 'tok-1', platform: 'ios', apnsEnvironment: 'sandbox', bundleId: 'ai.ghostaff.app.dev', clears: true })),
  tap: null as ((d: PushData) => void) | null,
  hide: null as ((d: PushData) => boolean) | null,
  dismissRoute: jest.fn(async (_route: string, _orgId: string | null) => {}),
};

jest.mock('@/lib/push/pushClient', () => ({
  permission: () => mockClient.permission(),
  requestPermission: () => mockClient.requestPermission(),
  deviceToken: () => mockClient.deviceToken(),
  onTap: (cb: (d: PushData) => void) => {
    mockClient.tap = cb;
    return () => {
      mockClient.tap = null;
    };
  },
  setForegroundFilter: (hide: (d: PushData) => boolean) => {
    mockClient.hide = hide;
  },
  dismissRoute: (route: string, orgId: string | null) => mockClient.dismissRoute(route, orgId),
}));

const mockServices = {
  registerDevice: jest.fn(async (..._args: unknown[]) => {}),
  forgetDevice: jest.fn(async (..._args: unknown[]) => {}),
};
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  registerDevice: (...args: unknown[]) => mockServices.registerDevice(...args),
  forgetDevice: (...args: unknown[]) => mockServices.forgetDevice(...args),
}));

const mockSupabase = {
  auth: {
    getSession: jest.fn(async () => ({ data: { session: { user: { id: 'user-1' } } } })),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: () => {} } } })),
    signOut: jest.fn(async () => ({ error: null })),
  },
};
// Getters: the imports above load these modules before this file's constants exist.
jest.mock('@/lib/supabase', () => ({
  storedSession: async () => null,
  get supabase() {
    return mockSupabase;
  },
}));

let mockSession: { user: { id: string } } | null = null;
let mockAuthLoading = false;
jest.mock('@/lib/auth/AuthContext', () => ({
  ...jest.requireActual('@/lib/auth/AuthContext'),
  useAuth: () => ({ session: mockSession, loading: mockAuthLoading }),
}));

const mockOrg = {
  organizations: [
    { id: 'org-1', name: 'Órdago' },
    { id: 'org-2', name: 'Ghostaff' },
  ],
  active: { id: 'org-1', name: 'Órdago' } as { id: string; name: string } | null,
  loading: false,
  choose: jest.fn(),
};
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => mockOrg }));

const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
}));

// Loaded for real only by the blocks that read a push's data and clear presented ones.
const mockPresented = {
  list: [] as unknown[],
  dismissed: [] as string[],
  failList: false,
};
jest.mock('expo-notifications', () => ({
  getPresentedNotificationsAsync: async () => {
    if (mockPresented.failList) throw new Error('no notification centre');
    return mockPresented.list;
  },
  dismissNotificationAsync: async (id: string) => {
    mockPresented.dismissed.push(id);
  },
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: { configure: () => {}, signOut: async () => {} },
}));

let push: ReturnType<typeof usePush> | null = null;
function Probe() {
  push = usePush();
  return <Text>{push.permission}</Text>;
}
// Stands in for the (app) layout: `ready` is «past every step of the way in».
function Gate({ ready }: { ready: boolean }) {
  useOpenPushTap(ready);
  return null;
}
const tree = (ready = true) => (
  <PushProvider>
    <Probe />
    <Gate ready={ready} />
  </PushProvider>
);
const signedIn = { user: { id: 'user-1' } };
const phoneZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

beforeEach(async () => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  await AsyncStorage.clear();
  mockSession = null;
  mockAuthLoading = false;
  mockOrg.active = { id: 'org-1', name: 'Órdago' };
  mockClient.permission.mockImplementation(async () => 'granted');
  mockClient.deviceToken.mockImplementation(async () => ({ token: 'tok-1', platform: 'ios', apnsEnvironment: 'sandbox', bundleId: 'ai.ghostaff.app.dev', clears: true }));
  mockServices.registerDevice.mockImplementation(async () => {});
  mockServices.forgetDevice.mockImplementation(async () => {});
  mockClient.tap = null;
  mockClient.hide = null;
  push = null;
});

describe('registering the device', () => {
  it('registers after sign-in when notifications are allowed, and remembers the token', async () => {
    const view = await render(tree());
    await waitFor(() => expect(push?.permission).toBe('granted'));
    expect(mockServices.registerDevice).not.toHaveBeenCalled();

    mockSession = signedIn;
    await view.rerender(tree());
    await waitFor(() => expect(mockServices.registerDevice).toHaveBeenCalledTimes(1));
    expect(mockServices.registerDevice).toHaveBeenCalledWith(mockSupabase, {
      token: 'tok-1',
      platform: 'ios',
      apnsEnvironment: 'sandbox',
      bundleId: 'ai.ghostaff.app.dev',
      timeZone: phoneZone,
      clears: true,
    });
    await waitFor(async () => expect(await AsyncStorage.getItem('ghostaff.pushToken')).toBe('tok-1'));
  });

  it('does not register while the person has not been asked, and does once they allow it', async () => {
    mockClient.permission.mockImplementation(async () => 'undetermined');
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(push?.permission).toBe('undetermined'));
    expect(mockServices.registerDevice).not.toHaveBeenCalled();
    expect(mockClient.deviceToken).not.toHaveBeenCalled();

    await act(async () => {
      await push?.ask();
    });
    await waitFor(() => expect(mockServices.registerDevice).toHaveBeenCalledTimes(1));
  });

  it('registers again after signing out and back in', async () => {
    mockSession = signedIn;
    const view = await render(tree());
    await waitFor(() => expect(mockServices.registerDevice).toHaveBeenCalledTimes(1));
    mockSession = null;
    await view.rerender(tree());
    mockSession = signedIn;
    await view.rerender(tree());
    await waitFor(() => expect(mockServices.registerDevice).toHaveBeenCalledTimes(2));
  });

  it(`sends ${FALLBACK_TIME_ZONE} when the phone names no time zone`, async () => {
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () => ({ resolvedOptions: () => ({ timeZone: undefined }) }) as unknown as Intl.DateTimeFormat,
    );
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockServices.registerDevice).toHaveBeenCalledTimes(1));
    expect(mockServices.registerDevice).toHaveBeenCalledWith(mockSupabase, expect.objectContaining({ timeZone: FALLBACK_TIME_ZONE }));
  });

  it(`tries once more with ${FALLBACK_TIME_ZONE} when the database doesn't know the phone's zone`, async () => {
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () => ({ resolvedOptions: () => ({ timeZone: 'Mars/Olympus' }) }) as unknown as Intl.DateTimeFormat,
    );
    mockServices.registerDevice.mockImplementationOnce(async () => {
      throw { code: '22023', message: 'unknown time zone' };
    });
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockServices.registerDevice).toHaveBeenCalledTimes(2));
    expect(mockServices.registerDevice).toHaveBeenNthCalledWith(1, mockSupabase, expect.objectContaining({ timeZone: 'Mars/Olympus' }));
    expect(mockServices.registerDevice).toHaveBeenNthCalledWith(2, mockSupabase, expect.objectContaining({ timeZone: FALLBACK_TIME_ZONE }));
    await waitFor(async () => expect(await AsyncStorage.getItem('ghostaff.pushToken')).toBe('tok-1'));
  });

  it('does not retry another failure', async () => {
    mockServices.registerDevice.mockImplementationOnce(async () => {
      throw { code: '42501', message: 'sign in first' };
    });
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockServices.registerDevice).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(mockServices.registerDevice).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem('ghostaff.pushToken')).toBeNull();
  });
});

describe('a tap', () => {
  it("on another organisation's push switches to it, then opens the route", async () => {
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockClient.tap).not.toBeNull());
    await act(async () => mockClient.tap?.({ kind: 'reply', orgId: 'org-2', route: '/chat/agent-9' }));

    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/chat/agent-9'));
    expect(mockOrg.choose).toHaveBeenCalledWith('org-2');
    expect(mockOrg.choose.mock.invocationCallOrder[0]).toBeLessThan(mockRouter.push.mock.invocationCallOrder[0] ?? 0);
  });

  it('in the organisation already open, or with none, only opens the route', async () => {
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockClient.tap).not.toBeNull());
    await act(async () => mockClient.tap?.({ kind: 'reply', orgId: 'org-1', route: '/conversacion/thread-1' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/conversacion/thread-1'));
    await act(async () => mockClient.tap?.({ kind: 'daily', route: '/decisiones' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/decisiones'));
    expect(mockOrg.choose).not.toHaveBeenCalled();
  });

  it('forgets a link held since before they were let in, so only the push opens', async () => {
    linkOpened('/decision/d1');
    nextLink('out', null);
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockClient.tap).not.toBeNull());
    await act(async () => mockClient.tap?.({ kind: 'daily', route: '/decisiones' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/decisiones'));
    expect(nextLink('in', 'user-1')).toBeNull();
  });

  it("that started the app is held while the (app) layout's steps are pending, and opened once they pass", async () => {
    // Cold start: the tap is there before the stored session is read.
    mockAuthLoading = true;
    const view = await render(tree(false));
    await waitFor(() => expect(mockClient.tap).not.toBeNull());
    await act(async () => mockClient.tap?.({ kind: 'reply', orgId: 'org-2', route: '/chat/agent-9' }));

    mockAuthLoading = false;
    mockSession = signedIn;
    await view.rerender(tree(false));
    await act(async () => {});
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockOrg.choose).not.toHaveBeenCalled();

    await view.rerender(tree(true));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/chat/agent-9'));
    expect(mockOrg.choose).toHaveBeenCalledWith('org-2');
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
  });

  it('held while signed in is dropped on signing out, never opened for the next account', async () => {
    mockSession = signedIn;
    const view = await render(tree(false));
    await waitFor(() => expect(mockClient.tap).not.toBeNull());
    await act(async () => mockClient.tap?.({ kind: 'daily', route: '/decisiones' }));

    mockSession = null;
    await view.rerender(tree(false));
    await act(async () => {});
    mockSession = { user: { id: 'user-2' } };
    await view.rerender(tree(true));
    await act(async () => {});
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});

describe('the foreground filter', () => {
  it('hides a reply for the chat on screen and shows one for another chat', async () => {
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockClient.hide).not.toBeNull());
    await act(async () => push?.setOnScreen('/chat/agent-1'));

    expect(mockClient.hide?.({ kind: 'reply', orgId: 'org-1', route: '/chat/agent-1' })).toBe(true);
    expect(mockClient.hide?.({ kind: 'reply', orgId: 'org-1', route: '/chat/agent-2' })).toBe(false);
    expect(mockClient.hide?.({ kind: 'daily', route: '/decisiones' })).toBe(false);

    await act(async () => push?.setOnScreen(null));
    expect(mockClient.hide?.({ kind: 'reply', orgId: 'org-1', route: '/chat/agent-1' })).toBe(false);
  });
});

describe('the same screen in two organisations', () => {
  // Every organisation has a General, at the same route.
  it("shows a push for the other one's General, and clears the pushes of the one switched to", async () => {
    mockSession = signedIn;
    const view = await render(tree());
    await waitFor(() => expect(mockClient.hide).not.toBeNull());
    await act(async () => push?.setOnScreen('/general'));
    expect(mockClient.hide?.({ kind: 'reply', orgId: 'org-1', route: '/general' })).toBe(true);
    expect(mockClient.hide?.({ kind: 'reply', orgId: 'org-2', route: '/general' })).toBe(false);

    mockClient.dismissRoute.mockClear();
    mockOrg.active = { id: 'org-2', name: 'Ghostaff' };
    await view.rerender(tree());
    expect(mockClient.dismissRoute.mock.calls).toEqual([['/general', 'org-2']]);
    expect(mockClient.hide?.({ kind: 'reply', orgId: 'org-2', route: '/general' })).toBe(true);
  });
});

describe('opening a chat clears its pushes', () => {
  // Opening the chat a push points at takes that push, and every other for the
  // same chat, off the phone's notification centre; returning to the app on
  // that chat does it again, for those that came while it was in the background.
  it('clears the pushes of the chat that comes on screen', async () => {
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockClient.hide).not.toBeNull());
    mockClient.dismissRoute.mockClear();

    await act(async () => push?.setOnScreen('/chat/agent-1'));
    expect(mockClient.dismissRoute).toHaveBeenCalledWith('/chat/agent-1', 'org-1');

    mockClient.dismissRoute.mockClear();
    await act(async () => push?.setOnScreen(null));
    expect(mockClient.dismissRoute).not.toHaveBeenCalled();
  });

  it('leaving a screen keeps the route of one opened over it', async () => {
    mockSession = signedIn;
    await render(tree());
    await waitFor(() => expect(mockClient.hide).not.toBeNull());
    await act(async () => push?.setOnScreen('/decisiones'));
    await act(async () => push?.setOnScreen('/chat/agent-1'));
    await act(async () => push?.leaveScreen('/decisiones'));
    expect(mockClient.hide?.({ kind: 'reply', orgId: 'org-1', route: '/chat/agent-1' })).toBe(true);

    await act(async () => push?.leaveScreen('/chat/agent-1'));
    expect(mockClient.hide?.({ kind: 'reply', orgId: 'org-1', route: '/chat/agent-1' })).toBe(false);
  });

  it('registers the phone when notifications were allowed in Ajustes and the app comes back', async () => {
    const { AppState } = jest.requireActual<typeof import('react-native')>('react-native');
    const listeners: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
      listeners.push(l);
      return { remove: () => {} };
    }) as never);
    try {
      mockClient.permission.mockImplementation(async () => 'denied');
      mockSession = signedIn;
      await render(tree());
      await waitFor(() => expect(push?.permission).toBe('denied'));
      expect(mockServices.registerDevice).not.toHaveBeenCalled();

      mockClient.permission.mockImplementation(async () => 'granted');
      await act(async () => listeners.forEach((l) => l('active')));
      await waitFor(() => expect(mockServices.registerDevice).toHaveBeenCalledTimes(1));
    } finally {
      spy.mockRestore();
    }
  });

  it('clears them again when the app comes back on that chat', async () => {
    const { AppState } = jest.requireActual<typeof import('react-native')>('react-native');
    const listeners: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
      listeners.push(l);
      return { remove: () => {} };
    }) as never);
    try {
      mockSession = signedIn;
      await render(tree());
      await waitFor(() => expect(mockClient.hide).not.toBeNull());
      await act(async () => push?.setOnScreen('/chat/agent-1'));
      mockClient.dismissRoute.mockClear();

      await act(async () => listeners.forEach((l) => l('active')));
      expect(mockClient.dismissRoute).toHaveBeenCalledWith('/chat/agent-1', 'org-1');

      mockClient.dismissRoute.mockClear();
      await act(async () => push?.setOnScreen(null));
      await act(async () => listeners.forEach((l) => l('active')));
      expect(mockClient.dismissRoute).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('dismissing the presented pushes of a route', () => {
  const { dismissRoute } = jest.requireActual<typeof import('@/lib/push/pushClient')>('@/lib/push/pushClient');
  const presented = (identifier: string, data: object) => ({
    request: { identifier, content: { data }, trigger: { type: 'push' } },
  });

  beforeEach(() => {
    mockPresented.list = [];
    mockPresented.dismissed = [];
    mockPresented.failList = false;
  });

  it("removes every push of that chat and leaves the others", async () => {
    mockPresented.list = [
      presented('a', { kind: 'reply', orgId: 'org-1', route: '/chat/agent-1' }),
      presented('b', { kind: 'reply', orgId: 'org-1', route: '/chat/agent-2' }),
      presented('c', { kind: 'reply', orgId: 'org-1', route: '/chat/agent-1' }),
      presented('d', { kind: 'daily', route: '/decisiones' }),
      presented('e', { kind: 'other' }),
    ];
    await dismissRoute('/chat/agent-1', 'org-1');
    expect(mockPresented.dismissed).toEqual(['a', 'c']);
  });

  // As expo-notifications lists what Android drew with the app closed: an identifier with its tag, no trigger, and
  // Android's own extras for data, with none of ours.
  const drawnByAndroid = (tag: string) => ({
    request: {
      identifier: `expo-notifications://foreign_notifications?tag=${encodeURIComponent(tag)}&id=0`,
      content: { data: { 'android.title': 'Jaime', 'android.text': 'Te ha contestado' } },
      trigger: null,
    },
  });

  it('removes those that came with the app closed on Android, which carry only a tag', async () => {
    const mine = drawnByAndroid(pushTag({ orgId: 'org-1', route: '/general' }, 'thread-1')!);
    const daily = drawnByAndroid(pushTag({ route: '/general' }, null)!);
    mockPresented.list = [
      mine,
      drawnByAndroid(pushTag({ orgId: 'org-2', route: '/general' }, 'thread-2')!),
      drawnByAndroid(pushTag({ orgId: 'org-1', route: '/chat/agent-1' }, 'thread-3')!),
      daily,
      drawnByAndroid('thread-of-an-older-engine'),
      drawnByAndroid('%'),
    ];
    await dismissRoute('/general', 'org-1');
    expect(mockPresented.dismissed).toEqual([mine.request.identifier, daily.request.identifier]);
  });

  it("leaves another organisation's push for the same route", async () => {
    mockPresented.list = [
      presented('a', { kind: 'reply', orgId: 'org-1', route: '/general' }),
      presented('b', { kind: 'reply', orgId: 'org-2', route: '/general' }),
    ];
    await dismissRoute('/general', 'org-2');
    expect(mockPresented.dismissed).toEqual(['b']);
  });

  it('never throws when the phone cannot list them', async () => {
    mockPresented.failList = true;
    await expect(dismissRoute('/decisiones', 'org-1')).resolves.toBeUndefined();
    expect(mockPresented.dismissed).toEqual([]);
  });
});

describe('signing out', () => {
  const { AuthProvider, FORGET_DEVICE_MS, useAuth } = jest.requireActual<typeof import('@/lib/auth/AuthContext')>('@/lib/auth/AuthContext');
  let auth: ReturnType<typeof useAuth> | null = null;
  function AuthProbe() {
    auth = useAuth();
    return null;
  }
  async function signedInApp() {
    await render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );
    await waitFor(() => expect(auth?.session).toBeTruthy());
  }

  afterEach(() => {
    jest.useRealTimers();
  });

  it('forgets the registered token before ending the session', async () => {
    await AsyncStorage.setItem('ghostaff.pushToken', 'tok-1');
    await signedInApp();

    await act(async () => auth?.signOut());
    expect(mockServices.forgetDevice).toHaveBeenCalledWith(mockSupabase, 'tok-1');
    expect(mockServices.forgetDevice.mock.invocationCallOrder[0]).toBeLessThan(mockSupabase.auth.signOut.mock.invocationCallOrder[0] ?? 0);
    expect(await AsyncStorage.getItem('ghostaff.pushToken')).toBeNull();
  });

  it('forgets it even once notifications are off in the phone settings', async () => {
    await AsyncStorage.setItem('ghostaff.pushToken', 'tok-1');
    mockClient.permission.mockImplementation(async () => 'denied');
    mockClient.deviceToken.mockImplementation(async () => null);
    await signedInApp();

    await act(async () => auth?.signOut());
    expect(mockServices.forgetDevice).toHaveBeenCalledWith(mockSupabase, 'tok-1');
  });

  it('with nothing registered, just signs out', async () => {
    await signedInApp();
    await act(async () => auth?.signOut());
    expect(mockServices.forgetDevice).not.toHaveBeenCalled();
    expect(mockSupabase.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('signs out only this device, never the person\'s other sessions', async () => {
    await signedInApp();
    await act(async () => auth?.signOut());
    expect(mockSupabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it("signs out when forgetting fails, and doesn't wait past the bound when it stalls", async () => {
    await AsyncStorage.setItem('ghostaff.pushToken', 'tok-1');
    await signedInApp();

    mockServices.forgetDevice.mockImplementationOnce(async () => {
      throw new Error('offline');
    });
    await act(async () => auth?.signOut());
    expect(mockSupabase.auth.signOut).toHaveBeenCalledTimes(1);

    jest.useFakeTimers();
    mockServices.forgetDevice.mockImplementationOnce(() => new Promise<void>(() => {}));
    await act(async () => {
      const out = auth?.signOut();
      await jest.advanceTimersByTimeAsync(FORGET_DEVICE_MS - 1);
      expect(mockSupabase.auth.signOut).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await out;
    });
    expect(mockSupabase.auth.signOut).toHaveBeenCalledTimes(2);
  });
});

describe("reading a push's data", () => {
  // The engine sends straight to APNs and FCM, not through Expo's service. On
  // an iPhone expo-notifications fills `content.data` only from a `body` key
  // Expo's service writes; our keys sit beside `aps`, which it hands over as
  // the trigger's payload. On Android they are FCM's data, in `content.data`.
  const { pushDataOf } = jest.requireActual<typeof import('@/lib/push/pushClient')>('@/lib/push/pushClient');
  const request = (content: object, trigger: object) => ({ identifier: 'n-1', content, trigger }) as never;

  it('on an iPhone, from the keys beside aps', () => {
    const r = request(
      { title: 'Legal', body: 'Te ha contestado', data: null },
      { type: 'push', payload: { aps: { alert: { title: 'Legal' } }, kind: 'reply', orgId: 'org-1', route: '/chat/agent-1' } },
    );
    expect(pushDataOf(r)).toEqual({ kind: 'reply', orgId: 'org-1', route: '/chat/agent-1' });
  });

  it('on Android, from the data', () => {
    const r = request({ data: { kind: 'daily', route: '/decisiones' } }, { type: 'push', remoteMessage: {} });
    expect(pushDataOf(r)).toEqual({ kind: 'daily', route: '/decisiones' });
  });

  it('a notice opens the page it names, like a bank whose permission ends soon', () => {
    const r = request(
      { data: null },
      { type: 'push', payload: { aps: {}, kind: 'notice', orgId: 'org-1', route: '/empresa/conexiones/banco' } },
    );
    expect(pushDataOf(r)).toEqual({ kind: 'notice', orgId: 'org-1', route: '/empresa/conexiones/banco' });
    expect(pushDataOf(request({ data: { kind: 'notice', route: 'https://example.com' } }, { type: 'push' }))).toBeNull();
  });

  it('nothing from a push that is not ours', () => {
    expect(pushDataOf(request({ data: { kind: 'other', route: '/x' } }, { type: 'push' }))).toBeNull();
    expect(pushDataOf(request({ data: { kind: 'reply', route: 'https://example.com' } }, { type: 'push' }))).toBeNull();
    expect(pushDataOf(request({ data: null }, { type: 'push', payload: { aps: {} } }))).toBeNull();
  });
});
