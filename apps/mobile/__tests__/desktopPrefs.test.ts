import { act, renderHook } from '@testing-library/react-native';
import { layoutStorage, useSidebarFolded } from '@/lib/desktopPrefs';

// Whether the desktop's sidebar is folded to its rail (resizable-panes.md,
// decisions 2 and 5): this browser's choice, kept across reloads.

const KEY = 'ghostaff.layout.sidebar';

function fakeStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}

const g = globalThis as { localStorage?: unknown };
afterEach(() => {
  delete g.localStorage;
});

describe('useSidebarFolded', () => {
  it('is open when nothing was saved', async () => {
    g.localStorage = fakeStorage();
    const { result } = await renderHook(() => useSidebarFolded());
    expect(result.current[0]).toBe(false);
  });

  it('is folded from the first render when this browser folded it', async () => {
    g.localStorage = fakeStorage({ [KEY]: '1' });
    const { result } = await renderHook(() => useSidebarFolded());
    expect(result.current[0]).toBe(true);
  });

  it('is open when what was saved is garbage', async () => {
    g.localStorage = fakeStorage({ [KEY]: 'x' });
    const { result } = await renderHook(() => useSidebarFolded());
    expect(result.current[0]).toBe(false);
  });

  it('remembers folding and opening again', async () => {
    const storage = fakeStorage();
    g.localStorage = storage;
    const { result } = await renderHook(() => useSidebarFolded());
    await act(async () => result.current[1](true));
    expect(result.current[0]).toBe(true);
    expect(storage.items.get(KEY)).toBe('1');
    await act(async () => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(storage.items.has(KEY)).toBe(false);
  });

  it('still folds where there is no storage, without remembering it', async () => {
    const { result } = await renderHook(() => useSidebarFolded());
    expect(result.current[0]).toBe(false);
    await act(async () => result.current[1](true));
    expect(result.current[0]).toBe(true);
  });

  it('still folds where the storage refuses to be read or written', async () => {
    g.localStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {},
    };
    const { result } = await renderHook(() => useSidebarFolded());
    expect(result.current[0]).toBe(false);
    await act(async () => result.current[1](true));
    expect(result.current[0]).toBe(true);
  });
});

// The panes' layouts (react-resizable-panels reads them while drawing): a
// browser that blocks storage must not take the desktop down with it.
describe('layoutStorage', () => {
  it('reads and writes the browser\'s storage', () => {
    const storage = fakeStorage({ a: '1' });
    g.localStorage = storage;
    expect(layoutStorage.getItem('a')).toBe('1');
    layoutStorage.setItem('b', '2');
    expect(storage.items.get('b')).toBe('2');
  });

  it('keeps the layout for the visit where the storage refuses', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });
    expect(layoutStorage.getItem('c')).toBeNull();
    expect(() => layoutStorage.setItem('c', '3')).not.toThrow();
    expect(layoutStorage.getItem('c')).toBe('3');
  });
});
