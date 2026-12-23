import { renderHook } from '@testing-library/react-native';
import type { GestureResponderEvent, LayoutChangeEvent } from 'react-native';
import { scrubFraction, useScrub } from '@/components/player/useScrub';

// Where a drag is goes by where it first touched plus how far it moved, never by a child's own locationX.

it('follows the finger from where it first touched', () => {
  expect(scrubFraction(50, 0, 200)).toBe(0.25);
  expect(scrubFraction(50, 100, 200)).toBe(0.75);
  expect(scrubFraction(150, -100, 200)).toBe(0.25);
});

it('stays on the track past either end, and at the start before it is measured', () => {
  expect(scrubFraction(180, 100, 200)).toBe(1);
  expect(scrubFraction(20, -100, 200)).toBe(0);
  expect(scrubFraction(50, 10, 0)).toBe(0);
});

describe('a finger on a track 200 wide, set down at 50', () => {
  const drag = async (...path: [number, number][]) => {
    const [moved, ended, cancelled] = [jest.fn(), jest.fn(), jest.fn()];
    const { result } = await renderHook(() => useScrub(moved, ended, cancelled));
    result.current.onLayout({ nativeEvent: { layout: { width: 200 } } } as LayoutChangeEvent);
    const h = result.current.panHandlers;
    let [x, y, t] = [0, 0, 1];
    const at = (nx: number, ny: number) => {
      const touch = { touchActive: true, startPageX: 0, startPageY: 0, startTimeStamp: 1, currentPageX: nx, currentPageY: ny, currentTimeStamp: ++t, previousPageX: x, previousPageY: y, previousTimeStamp: t - 1 };
      [x, y] = [nx, ny];
      const touchHistory = { touchBank: [touch], numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: t };
      return { nativeEvent: { locationX: 50, touches: [touch] }, touchHistory } as unknown as GestureResponderEvent;
    };
    h.onStartShouldSetResponder!(at(0, 0));
    h.onResponderGrant!(at(0, 0));
    for (const [nx, ny] of path) h.onResponderMove!(at(nx, ny));
    h.onResponderRelease!(at(x, y));
    return { moved, ended, cancelled };
  };

  it('jumps where it taps, and where a drag along it ends, even one that strays down', async () => {
    expect((await drag()).ended).toHaveBeenCalledWith(0.25);
    const { ended, cancelled } = await drag([20, 2], [100, 60], [50, 120]);
    expect(ended).toHaveBeenCalledWith(0.5);
    expect(cancelled).not.toHaveBeenCalled();
  });

  it('leaves the place alone when it swipes up or down the page', async () => {
    const { moved, ended, cancelled } = await drag([2, -30], [100, -200]);
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(moved).toHaveBeenCalledTimes(1);
    expect(ended).not.toHaveBeenCalled();
  });
});
