import type { AuthSessionOpenOptions } from 'expo-web-browser';

// The web's twin of authWindow.native.ts. A browser (Safari above all) blocks
// a window opened after an await, and connecting an account asks the engine for
// the sign-in link first. So the press opens the window at once, blank, under a
// name of ours, and expo-web-browser's own `window.open` with that name later
// loads the link into it instead of opening a new, blocked one.

const NAME = 'ghostaff-sign-in';
// expo-web-browser's popup: 500 × 650, centred, with the address bar.
const WIDTH = 500;
const HEIGHT = 650;

export type AuthWindow = {
  /** For `WebBrowser.openAuthSessionAsync`, so it reuses the window. */
  options?: AuthSessionOpenOptions;
  /** Closes the blank window when the sign-in never starts. */
  close: () => void;
};

/** Call it inside the press, before any await. */
export function openAuthWindow(): AuthWindow {
  if (typeof window === 'undefined' || typeof window.open !== 'function') return { close: () => {} };
  const top = Math.max(0, Math.round((window.screen.height - HEIGHT) / 2));
  const left = Math.max(0, Math.round((window.screen.width - WIDTH) / 2));
  const features = `toolbar=no,menubar=no,location=yes,resizable=yes,status=no,scrollbars=yes,top=${top},left=${left},width=${WIDTH},height=${HEIGHT}`;
  // Blocked even now, it is null: expo-web-browser then throws ERR_WEB_BROWSER_BLOCKED, which the app explains.
  const opened = window.open('', NAME, features);
  return {
    options: { windowName: NAME, windowFeatures: features },
    close: () => {
      if (opened && !opened.closed) opened.close();
    },
  };
}
