import type { AuthWindow } from './authWindow';

// The phone's twin of authWindow.ts: the in-app browser opens after an await
// without trouble, so there is nothing to open ahead.

export function openAuthWindow(): AuthWindow {
  return { close: () => {} };
}
