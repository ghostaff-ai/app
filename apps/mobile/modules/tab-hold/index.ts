import { requireOptionalNativeModule } from 'expo';

// A long press on a tab of the phone's own tab bar (hold-space-tab.md). The bar is drawn by
// iOS and Android themselves, which tell the app about a tap only; this module listens for a
// hold on it and says which tab, by its label. Absent on the web and in builds made before it.

type TabHold = {
  /** Starts listening on the tab bar, once it is on screen; calling it again is harmless. */
  start(): void;
  addListener(event: 'onTabHold', listener: (e: { label: string }) => void): { remove(): void };
};

export const tabHold = requireOptionalNativeModule<TabHold>('TabHold');
