import { useCallback, useState } from 'react';

// How this browser left the desktop's sidebar (resizable-panes.md, decisions 2
// and 5): folded to its rail or open. One person's layout on one browser, so
// it lives in localStorage, not in the account; read synchronously, so a reload
// draws the rail from the first frame. Where there is no storage (a phone, a
// browser that blocks it) the sidebar still folds, it just isn't remembered.

const SIDEBAR_KEY = 'ghostaff.layout.sidebar';

type Storage = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

function storage(): Storage | null {
  const s = (globalThis as { localStorage?: Storage }).localStorage;
  return s ?? null;
}

function readFolded(): boolean {
  try {
    return storage()?.getItem(SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}

function writeFolded(folded: boolean) {
  try {
    if (folded) storage()?.setItem(SIDEBAR_KEY, '1');
    else storage()?.removeItem(SIDEBAR_KEY);
  } catch {
    // Not remembered: the sidebar folds all the same.
  }
}

export function useSidebarFolded(): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState(readFolded);
  const set = useCallback((next: boolean) => {
    writeFolded(next);
    setFolded(next);
  }, []);
  return [folded, set];
}
