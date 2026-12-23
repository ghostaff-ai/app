// A screen that throws while it draws shows a calm fallback instead of a blank
// or red screen, and «Reintentar» draws it again. Both layouts hand expo-router
// this fallback as their `ErrorBoundary`; expo-router wraps the route in its own
// `Try`, which is what this test renders around a throwing child.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Try } from 'expo-router/build/views/Try';
import { Text } from 'react-native';
import { crashReport } from '@ghostaff/shared';
import { CrashScreen } from '@/components/CrashScreen';

const mockCount = jest.fn();
jest.mock('@/lib/usage', () => ({ count: (...a: unknown[]) => mockCount(...a) }));

let mockShouldThrow = true;
function Flaky() {
  if (mockShouldThrow) throw new Error('boom');
  return <Text>La pantalla</Text>;
}

let consoleError: jest.SpyInstance;
beforeEach(() => {
  mockShouldThrow = true;
  mockCount.mockClear();
  // React logs the caught error too; keep the test output quiet.
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

describe('CrashScreen', () => {
  it('replaces a screen that failed to draw, and logs why', async () => {
    await render(
      <Try catch={CrashScreen}>
        <Flaky />
      </Try>,
    );
    expect(screen.getByText('Algo ha fallado')).toBeTruthy();
    expect(screen.queryByText('La pantalla')).toBeNull();
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: 'boom' }));
  });

  it('draws the screen again on «Reintentar»', async () => {
    await render(
      <Try catch={CrashScreen}>
        <Flaky />
      </Try>,
    );
    mockShouldThrow = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('La pantalla')).toBeTruthy();
    expect(screen.queryByText('Algo ha fallado')).toBeNull();
  });

  it('counts the crash for the organisation, where and what kind, and shows the code it counted', async () => {
    const SignedIn = (props: Parameters<typeof CrashScreen>[0]) => <CrashScreen {...props} orgId="org-1" pathname="/chat/agent-1" />;
    await render(
      <Try catch={SignedIn}>
        <Flaky />
      </Try>,
    );
    const { code } = crashReport(new Error('boom'));
    expect(mockCount).toHaveBeenCalledWith('org-1', 'screen_crashed', { screen: 'chat', error: 'error', message: 'boom', code });
    expect(screen.getByTestId('crash-code')).toHaveTextContent(`Código ${code}`);
  });

  it('counts it once, where it happened, while the person goes to other screens', async () => {
    const error = new Error('boom');
    const at = (pathname: string) => <CrashScreen error={error} retry={async () => {}} orgId="org-1" pathname={pathname} />;
    const shown = await render(at('/general'));
    await shown.rerender(at('/decisiones'));
    expect(mockCount.mock.calls).toEqual([['org-1', 'screen_crashed', expect.objectContaining({ screen: 'general' })]]);
  });

  it('counts nothing before sign-in, with no organisation to count it for', async () => {
    await render(
      <Try catch={CrashScreen}>
        <Flaky />
      </Try>,
    );
    expect(mockCount).not.toHaveBeenCalled();
  });

  // Each deploy replaces the web's files: a tab opened before it asks for screens that are gone (2026-12-23).
  describe('on the web, when a screen\'s file is no longer there', () => {
    const { Platform } = require('react-native');
    const os = Platform.OS;
    const reload = jest.fn();
    const fetched = jest.fn(async (..._a: unknown[]) => ({}));
    const kept = new Map<string, string>();
    const gone = (file: string) => Object.assign(new Error(`Loading module ${file} failed.\n(error: ${file})`), { name: 'AsyncRequireError', request: `https://ghostaff.ai${file}` });
    const crash = (error: Error) => <CrashScreen error={error} retry={async () => {}} orgId="org-1" pathname="/general" />;
    const g = globalThis as Record<string, unknown>;
    const before = { location: g.location, sessionStorage: g.sessionStorage, navigator: g.navigator, fetch: g.fetch };
    const set = (key: string, value: unknown) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    beforeEach(() => {
      Platform.OS = 'web';
      reload.mockClear();
      kept.clear();
      set('location', { reload });
      set('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
      set('navigator', { onLine: true });
      fetched.mockClear();
      set('fetch', fetched);
    });
    afterEach(() => {
      Platform.OS = os;
      for (const [k, v] of Object.entries(before)) set(k, v);
    });

    it('loads the new version by itself, with no error shown or counted', async () => {
      await render(crash(gone('/a-1.js')));
      expect(reload).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Algo ha fallado')).toBeNull();
      expect(mockCount).not.toHaveBeenCalled();
      // Past the cache, which keeps «not there» for a year.
      expect(fetched).toHaveBeenCalledWith('https://ghostaff.ai/a-1.js', { cache: 'reload' });
    });

    it('does it once per file: failing again shows the error, and «Reintentar» loads the page again', async () => {
      const first = await render(crash(gone('/a-1.js')));
      await first.unmount();
      reload.mockClear();
      await render(crash(gone('/a-1.js')));
      expect(reload).not.toHaveBeenCalled();
      expect(mockCount).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('does it again for another file, after a later deploy', async () => {
      const first = await render(crash(gone('/a-1.js')));
      await first.unmount();
      await render(crash(gone('/a-2.js')));
      expect(reload).toHaveBeenCalledTimes(2);
    });

    it('without a connection it stays, and says so', async () => {
      set('navigator', { onLine: false });
      await render(crash(gone('/a-1.js')));
      expect(reload).not.toHaveBeenCalled();
      expect(screen.getByText('No hay conexión')).toBeTruthy();
    });

    it('leaves any other error as it was', async () => {
      await render(crash(new Error('boom')));
      expect(reload).not.toHaveBeenCalled();
      expect(screen.getByText('Algo ha fallado')).toBeTruthy();
    });
  });
});
