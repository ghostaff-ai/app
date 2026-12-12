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

/**
 * Where the panes' layouts live (components/desktop/Panes.web.tsx): this
 * browser's storage, or, where it refuses (storage blocked for the site), a
 * memory that lasts the visit. react-resizable-panels reads it while drawing,
 * so a storage that throws would otherwise take the whole desktop down.
 */
const memory = new Map<string, string>();
export const layoutStorage = {
  getItem(key: string): string | null {
    try {
      const s = storage();
      if (s) return s.getItem(key);
    } catch {
      // Refused: the visit's memory instead.
    }
    return memory.get(key) ?? null;
  },
  setItem(key: string, value: string) {
    try {
      const s = storage();
      if (s) return s.setItem(key, value);
    } catch {
      // Refused: the visit's memory instead.
    }
    memory.set(key, value);
  },
};

export function useSidebarFolded(): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState(readFolded);
  const set = useCallback((next: boolean) => {
    writeFolded(next);
    setFolded(next);
  }, []);
  return [folded, set];
}
