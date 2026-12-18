import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsDesktop } from './layout';

// The tab bar is ours (components/TabBar.tsx): a pill floating over the bottom of the four main
// screens, the same on a phone and on a narrow web window, so each of them clears the status bar and
// leaves the pill its room itself. A page opened from Empresa has no bar: its header holds the way back.
// On a desktop there is none either: the sidebar sits beside the screen (lib/layout.ts).

/** The pill's height, and the least it floats above the edge. */
export const TAB_BAR_HEIGHT = 62;
export const TAB_BAR_MARGIN = 14;
/** Over a home indicator, a little air between it and the pill, so the pill never sits on the screen's edge (Álvaro, 2026-12-18). */
export const TAB_BAR_LIFT = 8;

type Insets = { top: number; bottom: number };

/** How far above the edge of the screen the pill floats: over the phone's home indicator. */
export const tabBarBottom = (insets: Insets): number => Math.max(insets.bottom + TAB_BAR_LIFT, TAB_BAR_MARGIN);

/** How far down a main screen's content starts. */
export const tabScreenTop = (desktop: boolean, insets: Insets): number => (desktop ? 24 : insets.top);

/** The room a main screen leaves at the bottom, so its last line clears the pill. */
export const tabBarSpace = (desktop: boolean, insets: Insets): number => (desktop ? 0 : tabBarBottom(insets) + TAB_BAR_HEIGHT + TAB_BAR_MARGIN);

/**
 * How far down a page of Empresa's own stack starts, under that stack's header. The header clears the
 * status bar on iOS (which also insets its scroll views) and on the web.
 */
export function tabStackScreenTop(os: string, desktop: boolean, insets: Insets): number {
  if (desktop) return 24;
  return os === 'android' ? insets.top : 0;
}

/** Whether the bar shows: on the four main screens. A page open over Empresa has its way back in its header. */
export const tabBarShown = (path: string): boolean => path === '/' || path === '/decisiones' || path === '/plan' || path === '/empresa';

export function useTabScreenTop(): number {
  return tabScreenTop(useIsDesktop(), useSafeAreaInsets());
}

/** `tabStackScreenTop` for the screen it is called in. */
export function useTabStackScreenTop(): number {
  const insets = useSafeAreaInsets();
  return tabStackScreenTop(Platform.OS, useIsDesktop(), insets);
}

export function useTabBarSpace(): number {
  return tabBarSpace(useIsDesktop(), useSafeAreaInsets());
}

// The tab bar hides while a decision is in focus in Decisiones (empresa-equipo-decision.md, decision 8):
// the screen says so, the tabs' layout listens. On a desktop there is no
// tab bar, and the sidebar stays.
let tabBarHidden = false;
const tabBarListeners = new Set<() => void>();

export function setTabBarHidden(hidden: boolean): void {
  if (hidden === tabBarHidden) return;
  tabBarHidden = hidden;
  for (const f of tabBarListeners) f();
}

const subscribeTabBar = (f: () => void) => {
  tabBarListeners.add(f);
  return () => void tabBarListeners.delete(f);
};

export function useTabBarHidden(): boolean {
  return useSyncExternalStore(subscribeTabBar, () => tabBarHidden, () => tabBarHidden);
}
