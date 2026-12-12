import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

// Whether the phone (or the browser) asks for less motion: what moves then
// stays still. Every agent's bubble asks (agent-working-look.md, decision 6),
// so they share one subscription instead of one each.

let reduced = false;
const listeners = new Set<() => void>();
let sub: { remove(): void } | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!sub) {
    const set = (value: boolean) => {
      if (value === reduced) return;
      reduced = value;
      listeners.forEach((l) => l());
    };
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(set)
      .catch(() => {});
    sub = AccessibilityInfo.addEventListener('reduceMotionChanged', set);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && sub) {
      sub.remove();
      sub = null;
    }
  };
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => reduced, () => reduced);
}
