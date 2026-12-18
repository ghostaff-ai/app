import { act, renderHook } from '@testing-library/react-native';
import { setTabBarHidden, TAB_BAR_HEIGHT, TAB_BAR_LIFT, TAB_BAR_MARGIN, tabBarBottom, tabBarShown, tabBarSpace, tabScreenTop, tabStackScreenTop, useTabBarHidden } from '@/lib/tabs';

const insets = { top: 47, bottom: 34 };
const none = { top: 0, bottom: 0 };

describe('the floating bar', () => {
  it('floats over the home indicator, and a little above the edge where there is none', () => {
    expect(tabBarBottom(insets)).toBe(34 + TAB_BAR_LIFT);
    expect(tabBarBottom(none)).toBe(TAB_BAR_MARGIN);
  });

  it('is left its room at the bottom of a main screen, and none on a desktop', () => {
    expect(tabBarSpace(false, insets)).toBeGreaterThan(tabBarBottom(insets) + TAB_BAR_HEIGHT);
    expect(tabBarSpace(true, insets)).toBe(0);
  });

  it('shows on the four main screens only', () => {
    expect(['/', '/decisiones', '/plan', '/empresa'].map(tabBarShown)).toEqual([true, true, true, true]);
    expect(['/empresa/cuenta', '/empresa/conexiones/clave', '/chat/x', '/plan/tarea/t1', '/plan/propuestas'].map(tabBarShown)).toEqual([false, false, false, false, false]);
  });
});

describe('where a screen starts', () => {
  it('clears the status bar on a main screen, with a fixed margin on a desktop', () => {
    expect(tabScreenTop(false, insets)).toBe(47);
    expect(tabScreenTop(true, insets)).toBe(24);
  });

  it('leaves a page of Empresa to its header on iOS and the web', () => {
    expect(tabStackScreenTop('ios', false, insets)).toBe(0);
    expect(tabStackScreenTop('web', false, none)).toBe(0);
    expect(tabStackScreenTop('android', false, insets)).toBe(47);
    expect(tabStackScreenTop('web', true, none)).toBe(24);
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
