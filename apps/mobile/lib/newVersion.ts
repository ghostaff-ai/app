import { Platform } from 'react-native';

// On the web each screen is a file of its own, fetched when it is first opened, and a deploy replaces
// them all: a tab opened before the deploy asks for files that are gone, and drawing the screen again asks
// for the same ones. Loading the page brings the new version, at the address the person was going to.

const KEY = 'ghostaff.reloadedFor';

/** Whether a screen failed because its file couldn't be fetched (expo's async-require). Never on a phone, which has them all. */
export function isMissingScreen(error: unknown): boolean {
  return Platform.OS === 'web' && error instanceof Error && error.name === 'AsyncRequireError';
}

export function isOffline(): boolean {
  return globalThis.navigator?.onLine === false;
}

/**
 * Whether loading the page may fix it: with a connection, and only once for each file, so one that is really
 * broken shows the error instead of loading the page for ever. Where the browser keeps nothing, never.
 */
export function mayReloadFor(error: Error): boolean {
  if (isOffline()) return false;
  try {
    return globalThis.sessionStorage.getItem(KEY) !== error.message;
  } catch {
    return false;
  }
}

/**
 * Loads the page for the file `error` missed, and remembers it did. The file is asked for again first, past the
 * browser's cache: the server's «not there» is kept as long as the file would be, and would hide it if a later
 * deploy brought it back.
 */
export async function reloadFor(error: Error & { request?: string }): Promise<void> {
  try {
    globalThis.sessionStorage.setItem(KEY, error.message);
  } catch {
    // A browser that keeps nothing: only the person's own «Reintentar» gets here (mayReloadFor).
  }
  if (error.request) await fetch(error.request, { cache: 'reload' }).catch(() => undefined);
  globalThis.location.reload();
}
