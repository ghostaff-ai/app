import * as Haptics from 'expo-haptics';
import { useEffect, useRef } from 'react';
import { tabHold } from '@/modules/tab-hold';

/**
 * Calls `onHold` when the tab labelled `label` is held on the phone's own tab bar (hold-space-tab.md),
 * with a light tap of the phone. Nothing on the web, nor on a build without the native module.
 */
export function useTabHold(label: string, onHold: () => void) {
  const latest = useRef({ label, onHold });
  latest.current = { label, onHold };
  useEffect(() => {
    if (!tabHold) return;
    const sub = tabHold.addListener('onTabHold', (e) => {
      if (e.label !== latest.current.label) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      latest.current.onHold();
    });
    tabHold.start();
    return () => sub.remove();
  }, []);
}
