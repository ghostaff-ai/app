// A chat read on another device: the engine's silent push wakes the app, which takes that chat's push off this phone and
// leaves every other, and one newer than the reading. It is never drawn itself.
import { pushTag } from '@ghostaff/shared';
import { Platform } from 'react-native';
import { clearReadPushes, deviceToken, setForegroundFilter } from '@/lib/push/pushClient';

type Task = (body: { data: unknown }) => Promise<unknown>;
const mock = {
  task: null as Task | null,
  register: jest.fn(async (_name: string): Promise<null> => null),
  list: [] as unknown[],
  dismissed: [] as string[],
  handler: null as { handleNotification: (n: unknown) => Promise<object> } | null,
};
const mockState = mock;

jest.mock('expo-task-manager', () => ({
  defineTask: (_name: string, run: Task) => {
    mockState.task = run;
  },
}));
jest.mock('expo-notifications', () => ({
  BackgroundNotificationTaskResult: { NewData: 0, NoData: 1, Failed: 2 },
  AndroidImportance: { HIGH: 4 },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  registerTaskAsync: (name: string) => mockState.register(name),
  getPermissionsAsync: async () => ({ granted: true }),
  setNotificationChannelAsync: async () => null,
  getDevicePushTokenAsync: async () => ({ data: 'tok-1' }),
  getPresentedNotificationsAsync: async () => mockState.list,
  dismissNotificationAsync: async (id: string) => {
    mockState.dismissed.push(id);
  },
  setNotificationHandler: (h: typeof mock.handler) => {
    mockState.handler = h;
  },
}));

const SENT = 1_800_000_000_000;
const clear = (thread: string) => ({ data: { data: { kind: 'clear', thread, sentAt: String(SENT) }, notification: null } });
const shown = (identifier: string, date: number) => ({ date, request: { identifier, content: { data: null }, trigger: null } });
const foreign = (tag: string) => `expo-notifications://foreign_notifications?tag=${encodeURIComponent(tag)}&id=0`;
const tag = (thread: string) => pushTag({ orgId: 'org-1', route: '/chat/a1' }, thread)!;
const on = (os: 'ios' | 'android') => jest.replaceProperty(Platform, 'OS', os);

beforeEach(() => {
  mock.list = [];
  mock.dismissed = [];
  mock.register.mockImplementation(async () => null);
});
afterEach(() => jest.restoreAllMocks());

it("on Android takes the chat's push away, drawn by the system or by the app, and no other chat's of the same screen", async () => {
  on('android');
  clearReadPushes();
  mock.list = [shown(foreign(tag('t1')), SENT - 60_000), shown(tag('t1'), SENT - 60_000), shown(foreign(tag('t2')), SENT - 60_000), shown('otra', SENT)];
  await mock.task!(clear('t1'));
  expect(mock.dismissed).toEqual([foreign(tag('t1')), tag('t1')]);
});

it('on an iPhone finds it by its collapse id, whose dates are in seconds', async () => {
  on('ios');
  clearReadPushes();
  mock.list = [shown('t1', SENT / 1000 - 60), shown('t2', SENT / 1000 - 60)];
  await mock.task!(clear('t1'));
  expect(mock.dismissed).toEqual(['t1']);
});

it.each(['ios', 'android'] as const)('on %s leaves a push that came after the reading was sent', async (os) => {
  on(os);
  clearReadPushes();
  const later = SENT + 60_000;
  mock.list = [os === 'ios' ? shown('t1', later / 1000) : shown(foreign(tag('t1')), later)];
  await mock.task!(clear('t1'));
  expect(mock.dismissed).toEqual([]);
});

it('does nothing for a push that is not one of these, nor for a tap', async () => {
  clearReadPushes();
  mock.list = [shown('t1', 0)];
  await mock.task!({ data: { data: { kind: 'reply', orgId: 'org-1', route: '/chat/a1' }, notification: {} } });
  await mock.task!({ data: { actionIdentifier: 'x', notification: {} } });
  await mock.task!({ data: { data: { kind: 'clear', sentAt: '1' }, notification: null } });
  expect(mock.dismissed).toEqual([]);
});

it('is not drawn when it comes with the app open', async () => {
  setForegroundFilter(() => false);
  const seen = await mock.handler!.handleNotification({ request: { identifier: 'x', content: { data: clear('t1').data.data }, trigger: null } });
  expect(seen).toEqual({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false });
});

it('the phone says it takes them only once it does', async () => {
  on('android');
  clearReadPushes();
  expect((await deviceToken())?.clears).toBe(true);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mock.register.mockImplementation(async () => {
    throw new Error('no background mode');
  });
  clearReadPushes();
  expect((await deviceToken())?.clears).toBe(false);
});
