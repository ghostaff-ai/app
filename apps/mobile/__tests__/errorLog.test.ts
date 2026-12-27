// The app's error log: what it notes, that it keeps it on the phone until the engine has it, and that failing to send
// is never itself reported.
import AsyncStorage from '@react-native-async-storage/async-storage';

const mockReport = jest.fn(async (..._: unknown[]) => {});
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ reportAppErrors: (...a: unknown[]) => mockReport(...a) }));
jest.mock('expo-updates', () => ({ runtimeVersion: 'r1', updateId: 'u1' }));

type Log = typeof import('@/lib/errorLog');
const engine = { url: 'https://engine', token: async () => 't' };
const real = { warn: console.warn, error: console.error };
type Handler = (e: unknown, fatal?: boolean) => void;
const utils = globalThis as unknown as { ErrorUtils: { getGlobalHandler: () => Handler; setGlobalHandler: (h: Handler) => void } };
const realHandler = utils.ErrorUtils?.getGlobalHandler?.();

const load = (): { log: Log; describeError: (e: unknown) => unknown } => {
  let out!: { log: Log; describeError: (e: unknown) => unknown };
  jest.isolateModules(() => {
    out = { log: require('@/lib/errorLog'), describeError: require('@ghostaff/shared').describeError };
  });
  return out;
};
const sent = () => mockReport.mock.calls.flatMap((c) => c[2] as { kind: string; name: string; message: string; path: string; times: number }[]);

// The first load compiles the modules, which on a busy machine takes longer than a test may.
beforeAll(() => void load(), 60_000);
beforeEach(async () => {
  jest.useFakeTimers();
  mockReport.mockReset();
  mockReport.mockImplementation(async () => {});
  await AsyncStorage.clear();
  console.warn = jest.fn();
  console.error = jest.fn();
});
afterEach(() => {
  jest.useRealTimers();
  Object.assign(console, real);
  if (realHandler) utils.ErrorUtils.setGlobalHandler(realHandler);
});

it('sends what a screen said, what the code logged and a crash, with the path and the build', async () => {
  const { log, describeError } = load();
  const before = jest.fn();
  let handler: Handler = before;
  utils.ErrorUtils = { getGlobalHandler: () => handler, setGlobalHandler: (h) => (handler = h) };
  log.startErrorLog();
  log.errorsAt('/general');
  log.sendErrorsTo(engine);
  describeError(new TypeError('Failed to fetch'));
  describeError(new TypeError('Failed to fetch'));
  console.warn('[chat] search', new Error('no index'));
  handler(new RangeError('boom'), true);
  expect(before).toHaveBeenCalledTimes(1);

  await jest.advanceTimersByTimeAsync(3_000);
  expect(mockReport).toHaveBeenCalledTimes(1);
  expect(mockReport.mock.calls[0]![1]).toMatchObject({ runtime: 'r1', update: 'u1' });
  expect(sent()).toEqual([
    expect.objectContaining({ kind: 'shown', name: 'TypeError', message: 'network: Failed to fetch', path: '/general', times: 2 }),
    expect.objectContaining({ kind: 'logged', name: 'Error', message: '[chat] search: no index' }),
    expect.objectContaining({ kind: 'crash', name: 'RangeError', message: 'boom' }),
  ]);
});

it('keeps them on the phone with nobody signed in, and the next launch sends them', async () => {
  const first = load().log;
  first.startErrorLog();
  first.noteError('crash', new Error('fell'));
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockReport).not.toHaveBeenCalled();

  const next = load().log;
  next.startErrorLog();
  next.sendErrorsTo(engine);
  await jest.advanceTimersByTimeAsync(3_000);
  expect(sent().map((e) => e.message)).toEqual(['fell']);
  await jest.advanceTimersByTimeAsync(0);
  expect(await AsyncStorage.getItem('ghostaff.errorLog')).toBe('[]');
});

it('tries again when they could not be sent, and does not report that', async () => {
  const { log } = load();
  log.startErrorLog();
  log.sendErrorsTo(engine);
  mockReport.mockImplementationOnce(async () => {
    throw new Error('offline');
  });
  log.noteError('unhandled', new Error('lost'));
  await jest.advanceTimersByTimeAsync(3_000);
  expect(mockReport).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(60_000);
  expect(mockReport).toHaveBeenCalledTimes(2);
  expect(mockReport.mock.calls[1]![2]).toEqual([expect.objectContaining({ message: 'lost' })]);
});
