// The web's sign-in window (lib/authWindow.ts). Jest resolves the phone's twin
// by default, so the web file is loaded by its full name.
const web: typeof import('@/lib/authWindow') = jest.requireActual('../lib/authWindow.ts');
const phone: typeof import('@/lib/authWindow') = jest.requireActual('../lib/authWindow.native.ts');

describe('the sign-in window on the web', () => {
  const realOpen = window.open;
  beforeAll(() => {
    Object.defineProperty(window, 'screen', { value: { width: 1500, height: 1050 }, configurable: true });
  });
  afterEach(() => {
    window.open = realOpen;
  });

  it('opens a blank window at once, under the name expo-web-browser is then told to reuse', () => {
    const popup = { closed: false, close: jest.fn() };
    const open = jest.fn().mockReturnValue(popup);
    window.open = open as unknown as typeof window.open;

    const w = web.openAuthWindow();

    expect(open).toHaveBeenCalledTimes(1);
    const [url, name, features] = open.mock.calls[0] as [string, string, string];
    expect(url).toBe('');
    expect(w.options).toEqual({ windowName: name, windowFeatures: features });
    // expo-web-browser's own popup: 500 × 650, centred on the screen.
    expect(features).toContain('width=500,height=650');
    expect(features).toContain('top=200,left=500');
    w.close();
    expect(popup.close).toHaveBeenCalled();
  });

  it('closing is harmless when the browser blocked it or it is already gone', () => {
    window.open = jest.fn().mockReturnValue(null) as unknown as typeof window.open;
    expect(() => web.openAuthWindow().close()).not.toThrow();

    const gone = { closed: true, close: jest.fn() };
    window.open = jest.fn().mockReturnValue(gone) as unknown as typeof window.open;
    web.openAuthWindow().close();
    expect(gone.close).not.toHaveBeenCalled();
  });
});

describe('the sign-in window on a phone', () => {
  it('opens nothing ahead: the in-app browser has no popup blocker', () => {
    const open = jest.fn();
    const realOpen = window.open;
    window.open = open as unknown as typeof window.open;
    const w = phone.openAuthWindow();
    window.open = realOpen;
    expect(open).not.toHaveBeenCalled();
    expect(w.options).toBeUndefined();
    expect(() => w.close()).not.toThrow();
  });
});
