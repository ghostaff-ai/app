// How long people wait is measured (app-speed.md, step 3): each spinner a screen shows, and how long the app takes to
// open, recorded as usage data in steps a person feels; and a list's pull-to-refresh spinner shows only for a pull.
import { act, render, renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { Loading } from '@/components/ui';
import { usePullRefresh } from '@/lib/hooks/usePullRefresh';
import { noteWhere, resetWaits, useLaunchAside, useLaunchStep, useLaunchTiming } from '@/lib/waits';

const mockCount = jest.fn();
jest.mock('@/lib/usage', () => ({ count: (...a: unknown[]) => mockCount(...a) }));
let mockE2E = false;
// Read on every use, so one test can be the end-to-end build. (A getter in the literal would be read once, by the spread.)
jest.mock('@/lib/env', () => Object.defineProperty({ ...jest.requireActual('@/lib/env') }, 'isE2E', { get: () => mockE2E }));

let now = Date.now();
beforeEach(() => {
  mockCount.mockClear();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  resetWaits();
});
afterEach(() => jest.restoreAllMocks());

describe('a screen that waits', () => {
  it('records how long its spinner showed, as a step', async () => {
    noteWhere('o1', 'chat');
    const shown = await render(<Loading />);
    now += 1500;
    await shown.unmount();
    expect(mockCount).toHaveBeenCalledWith('o1', 'screen_waited', { screen: 'chat', wait: 'under_3s' });
  });

  it('records that the person left when they went elsewhere before it showed', async () => {
    noteWhere('o1', 'chat');
    const shown = await render(<Loading />);
    now += 4000;
    noteWhere('o1', 'equipo');
    await shown.unmount();
    expect(mockCount).toHaveBeenCalledWith('o1', 'screen_waited', { screen: 'chat', wait: 'left' });
  });

  it('writes the exact time to the log in the end-to-end build, where the smoothness tools read it, and not in a released one', async () => {
    const globals = globalThis as unknown as { __DEV__: boolean };
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    globals.__DEV__ = false;
    try {
      noteWhere('o1', 'chat');
      const released = await render(<Loading />);
      now += 1500;
      await released.unmount();
      expect(log).not.toHaveBeenCalled();
      mockE2E = true;
      const tested = await render(<Loading />);
      now += 1500;
      await tested.unmount();
      expect(log).toHaveBeenCalledWith('[waits] chat: showed after 1500 ms');
    } finally {
      globals.__DEV__ = true;
      mockE2E = false;
    }
  });

  it('records nothing on the way in, before an organisation is open', async () => {
    noteWhere(null, null);
    const shown = await render(<Loading />);
    await shown.unmount();
    expect(mockCount).not.toHaveBeenCalled();
  });
});

describe('opening the app', () => {
  it('is recorded once, when the screens open', async () => {
    const { rerender } = await renderHook(({ open }: { open: boolean }) => useLaunchTiming(open, 'o1'), { initialProps: { open: false } });
    expect(mockCount).not.toHaveBeenCalled();
    now += 800;
    await rerender({ open: true });
    await rerender({ open: false });
    await rerender({ open: true });
    expect(mockCount).toHaveBeenCalledTimes(1);
    expect(mockCount.mock.calls[0]?.slice(0, 2)).toEqual(['o1', 'app_opened']);
  });

  it('says which step took longest, and how long that one took', async () => {
    type Way = { session: boolean; organizations: boolean; open: boolean };
    const { rerender } = await renderHook(
      ({ session, organizations, open }: Way) => {
        useLaunchStep('session', session);
        useLaunchStep('organizations', organizations);
        useLaunchTiming(open, 'o1');
      },
      { initialProps: { session: true, organizations: false, open: false } },
    );
    now += 400;
    await rerender({ session: false, organizations: true, open: false });
    now += 1200;
    await rerender({ session: false, organizations: false, open: true });
    expect(mockCount).toHaveBeenCalledWith('o1', 'app_opened', expect.objectContaining({ step: 'organizations', step_wait: 'under_3s' }));
  });

  it.each(['ios', 'android', 'web'] as const)('says it was opened on %s', async (platform) => {
    jest.replaceProperty(Platform, 'OS', platform);
    await renderHook(() => useLaunchTiming(true, 'o1'));
    expect(mockCount).toHaveBeenCalledWith('o1', 'app_opened', expect.objectContaining({ platform }));
  });

  it('says «other» when most of it went outside the steps it knows', async () => {
    const { rerender } = await renderHook(
      ({ session, open }: { session: boolean; open: boolean }) => {
        useLaunchStep('session', session);
        useLaunchTiming(open, 'o1');
      },
      { initialProps: { session: true, open: false } },
    );
    now += 100;
    await rerender({ session: false, open: false });
    now += 30_000;
    await rerender({ session: false, open: true });
    expect(mockCount.mock.calls[0]?.[2]).toMatchObject({ step: 'other', step_wait: 'over_10s' });
  });

  it('is not recorded when the person had something to do on the way, however quick (a sign-in)', async () => {
    const { rerender } = await renderHook(
      ({ aside, open }: { aside: boolean; open: boolean }) => {
        useLaunchAside(aside);
        useLaunchTiming(open, 'o1');
      },
      { initialProps: { aside: true, open: false } },
    );
    now += 5000;
    await rerender({ aside: false, open: true });
    expect(mockCount).not.toHaveBeenCalled();
  });

  it('is not recorded when it took longer than anyone waits', async () => {
    now += 120_000;
    await renderHook(() => useLaunchTiming(true, 'o1'));
    expect(mockCount).not.toHaveBeenCalled();
  });
});

describe('pull to refresh', () => {
  it('spins only while a pull reloads', async () => {
    let done!: () => void;
    const reload = () => new Promise<void>((r) => (done = r));
    const { result } = await renderHook(() => usePullRefresh(reload));
    expect(result.current.refreshing).toBe(false);
    await act(async () => result.current.onRefresh());
    expect(result.current.refreshing).toBe(true);
    await act(async () => done());
    expect(result.current.refreshing).toBe(false);
  });
});
