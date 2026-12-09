import { act, renderHook } from '@testing-library/react-native';
import { setTabBarHidden, tabBarSpace, tabScreenTop, tabStackHeaderOptions, tabStackScreenTop, useTabBarHidden, WEB_TAB_BAR_ROOM } from '@/lib/tabs';

// Measured on an iPhone SE (iOS 26) inside a tab: the status bar, and the floating tab bar.
const insets = { top: 20, bottom: 83 };

describe('tabBarSpace', () => {
  it('is the bottom inset NativeTabs measures on iOS: the floating bar and the home indicator', () => {
    expect(tabBarSpace('ios', false, insets)).toBe(83);
  });

  it('is nothing where the system already keeps the screen clear, or there is no bar below', () => {
    expect(tabBarSpace('android', false, insets)).toBe(0);
    expect(tabBarSpace('web', false, insets)).toBe(0);
    expect(tabBarSpace('web', true, insets)).toBe(0);
  });
});

describe('tabScreenTop', () => {
  it('leaves iOS scroll views to the system, but clears the status bar for a screen that does not scroll', () => {
    expect(tabScreenTop('ios', false, insets, true)).toBe(0);
    expect(tabScreenTop('ios', false, insets, false)).toBe(20);
  });

  it('always clears the status bar on Android', () => {
    expect(tabScreenTop('android', false, insets, true)).toBe(20);
    expect(tabScreenTop('android', false, insets, false)).toBe(20);
  });

  it('leaves room for the floating bar at the top of a narrow web page, and a fixed margin on a desktop', () => {
    expect(tabScreenTop('web', false, { top: 0, bottom: 0 }, false)).toBe(WEB_TAB_BAR_ROOM);
    expect(tabScreenTop('web', true, insets, false)).toBe(24);
  });
});

describe('a tab\'s own stack (Empresa\'s pages, under their header)', () => {
  it('moves the header below the floating bar on a narrow web page, so the back arrow is not under it', () => {
    expect(tabStackHeaderOptions('web', false)).toEqual({ headerStatusBarHeight: WEB_TAB_BAR_ROOM });
  });

  it('leaves the header alone on a phone and on a desktop', () => {
    expect(tabStackHeaderOptions('ios', false)).toEqual({});
    expect(tabStackHeaderOptions('android', false)).toEqual({});
    expect(tabStackHeaderOptions('web', true)).toEqual({});
  });

  it('does not leave the bar room again under that header on a narrow web page', () => {
    expect(tabStackScreenTop('web', false, { top: 0, bottom: 0 })).toBe(0);
  });

  it('starts where a tab screen does on a phone and on a desktop', () => {
    expect(tabStackScreenTop('ios', false, insets)).toBe(tabScreenTop('ios', false, insets, true));
    expect(tabStackScreenTop('android', false, insets)).toBe(tabScreenTop('android', false, insets, true));
    expect(tabStackScreenTop('web', true, insets)).toBe(24);
  });
});

describe('the tab bar while a decision is in focus', () => {
  it('hides and comes back, telling whoever listens', async () => {
    const { result } = await renderHook(() => useTabBarHidden());
    expect(result.current).toBe(false);
    await act(() => setTabBarHidden(true));
    expect(result.current).toBe(true);
    await act(() => setTabBarHidden(false));
    expect(result.current).toBe(false);
  });
});
