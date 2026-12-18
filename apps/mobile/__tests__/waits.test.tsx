// How long people wait is measured (app-speed.md, step 3): each spinner a screen shows, and how long the app takes to
// open, recorded as usage data in steps a person feels; and a list's pull-to-refresh spinner shows only for a pull.
import { act, render, renderHook } from '@testing-library/react-native';
import { Loading } from '@/components/ui';
import { usePullRefresh } from '@/lib/hooks/usePullRefresh';
import { noteWhere, resetWaits, useLaunchTiming } from '@/lib/waits';

const mockCount = jest.fn();
jest.mock('@/lib/usage', () => ({ count: (...a: unknown[]) => mockCount(...a) }));

// waits.ts counts a launch from when it was loaded, with the real clock.
let now = Date.now();
beforeEach(() => {
  mockCount.mockClear();
  resetWaits();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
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

  it('is not recorded when the person did something on the way (a sign-in)', async () => {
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
