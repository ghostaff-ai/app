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

  it('counts nothing before sign-in, with no organisation to count it for', async () => {
    await render(
      <Try catch={CrashScreen}>
        <Flaky />
      </Try>,
    );
    expect(mockCount).not.toHaveBeenCalled();
  });
});
