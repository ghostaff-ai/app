import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { HeaderOptions } from 'expo-router/react-navigation';
import { useIsDesktop } from './layout';

// On the phone the tab bar is the system's, at the bottom (expo-router's
// NativeTabs). On iOS 26 it floats over the screen; on Android each screen is
// laid out above it. On a narrow web window it floats over the top of the
// page, so the tab screens leave it room. On a desktop there is no tab bar:
// the sidebar sits beside the screen (lib/layout.ts).
//
// What clears the bars for a tab screen, by platform:
// - iOS: NativeTabs turns on automatic content insets for the first scroll
//   view in each tab, top (status bar) and bottom (tab bar). A screen that
//   doesn't scroll (Decisiones' deck) gets neither and must leave the room
//   itself: `useTabScreenTop({ scrolls: false })` and `useTabBarSpace()`.
// - Android: NativeTabs wraps every tab screen in a safe-area view that keeps
//   it above the tab bar; the status bar at the top is the screen's to clear.
//
// Empresa is a tab with its own stack (empresa/_layout.tsx): its pages open
// under a header holding the way back. On a narrow web window that header
// leaves the floating bar room itself (`tabStackHeaderOptions`), so the pages
// under it don't add it again (`useTabStackScreenTop`).

/** The room the floating bar takes at the top of a narrow web window. */
export const WEB_TAB_BAR_ROOM = 72;

type Insets = { top: number; bottom: number };

const narrowWeb = (os: string, desktop: boolean) => os === 'web' && !desktop;

/** How far down a tab screen's content starts (see above). */
export function tabScreenTop(os: string, desktop: boolean, insets: Insets, scrolls: boolean): number {
  if (desktop) return 24;
  if (os === 'web') return WEB_TAB_BAR_ROOM;
  const systemClearsIt = os === 'ios' && scrolls;
  return systemClearsIt ? 0 : insets.top;
}

/**
 * The header options of a tab's own stack. On a narrow web window its header
 * starts below the floating bar, so the back arrow isn't under it: on the web
 * the native stack draws React Navigation's JS header, which takes
 * `headerStatusBarHeight` as the room above its content. Nothing changes
 * elsewhere: a phone's bar is at the bottom and its header clears the status
 * bar itself; a desktop has no bar.
 */
export function tabStackHeaderOptions(os: string, desktop: boolean): Pick<HeaderOptions, 'headerStatusBarHeight'> {
  return narrowWeb(os, desktop) ? { headerStatusBarHeight: WEB_TAB_BAR_ROOM } : {};
}

/**
 * How far down a page of a tab's own stack starts, under that stack's header.
 * On a narrow web window the header already cleared the floating bar
 * (`tabStackHeaderOptions`); elsewhere it is a tab screen's top, as before.
 */
export function tabStackScreenTop(os: string, desktop: boolean, insets: Insets): number {
  return narrowWeb(os, desktop) ? 0 : tabScreenTop(os, desktop, insets, true);
}

/**
 * How much room a tab screen that doesn't scroll leaves at the bottom so the
 * tab bar doesn't cover it. Only iOS needs any: there each tab screen gets its
 * own safe-area provider from NativeTabs, measured by UIKit, so its bottom
 * inset is the floating bar plus the home indicator, the bar's real height on
 * any phone and text size. Android already lays the screen out above the bar,
 * the web's bar is at the top and a desktop has none.
 */
export function tabBarSpace(os: string, desktop: boolean, insets: Insets): number {
  return os === 'ios' && !desktop ? insets.bottom : 0;
}

export function useTabScreenTop({ scrolls = true }: { scrolls?: boolean } = {}): number {
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  return tabScreenTop(Platform.OS, desktop, insets, scrolls);
}

/** `tabStackScreenTop` for the screen it is called in. */
export function useTabStackScreenTop(): number {
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  return tabStackScreenTop(Platform.OS, desktop, insets);
}

export function useTabBarSpace(): number {
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  return tabBarSpace(Platform.OS, desktop, insets);
}

// The tab bar hides while a decision is in focus in Decisiones (empresa-equipo-decision.md, decision 8):
// the screen says so, the tabs' layout listens. On the web the floating bar can't be hidden (expo-router's
// web tabs ignore it); on a desktop there is no tab bar, and the sidebar stays.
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
