// A screen that throws while it draws shows a calm fallback instead of a blank
// or red screen, and «Reintentar» draws it again. Both layouts hand expo-router
// this fallback as their `ErrorBoundary`; expo-router wraps the route in its own
// `Try`, which is what this test renders around a throwing child.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Try } from 'expo-router/build/views/Try';
import { Text } from 'react-native';
import { CrashScreen } from '@/components/CrashScreen';

let mockShouldThrow = true;
function Flaky() {
  if (mockShouldThrow) throw new Error('boom');
  return <Text>La pantalla</Text>;
}

let consoleError: jest.SpyInstance;
beforeEach(() => {
  mockShouldThrow = true;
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
});
